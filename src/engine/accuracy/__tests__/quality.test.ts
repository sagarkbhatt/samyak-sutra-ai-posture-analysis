/* Quality assessor: segment-length sanity, visibility, angular-velocity
   pause gating, MAD outlier rejection, combined weighting. */
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/types'
import type { PoseResult } from '@shared/types'
import type { QualityAssessor } from '@shared/pipeline'
import { createQualityAssessor } from '../index'
import { PAUSE_SUSTAIN_MS } from '../quality'
import { ELBOW_FLEXION_LEFT, makeBodyPose, seededRandom, setW, PoseLandmark } from './fixtures'

const FPS = 30
const DT_MS = 1000 / FPS

function newAssessor(): QualityAssessor {
  return createQualityAssessor(ELBOW_FLEXION_LEFT, 'left', DEFAULT_SETTINGS)
}

/** Feed `n` standard-body frames at a fixed angle; returns the next t (ms). */
function warmUp(assessor: QualityAssessor, n: number, angleDeg = 60, t0 = 0): number {
  for (let i = 0; i < n; i++) {
    assessor.assess(makeBodyPose(t0 + i * DT_MS), angleDeg, t0 + i * DT_MS)
  }
  return t0 + n * DT_MS
}

describe('MovementQualityAssessor — segment sanity', () => {
  it('flags a frame whose thigh is stretched beyond tolerance', () => {
    const assessor = newAssessor()
    const t = warmUp(assessor, 30)

    // Thigh is 0.4 m in the standard body; stretch it to 0.6 m (+50%,
    // beyond the 25% tolerance) — a classic depth glitch.
    const stretched = makeBodyPose(t, (world) => {
      setW(world, PoseLandmark.LEFT_KNEE, 0.1, -0.6, 0)
    })
    const q = assessor.assess(stretched, 60, t)
    expect(q.segmentSanityOk).toBe(false)
    expect(q.weight).toBe(0)

    // The very next clean frame passes again — the glitch did not poison
    // the running median.
    const clean = makeBodyPose(t + DT_MS)
    expect(assessor.assess(clean, 60, t + DT_MS).segmentSanityOk).toBe(true)
  })

  it('does not flag before the running median has warmed up', () => {
    const assessor = newAssessor()
    const q = assessor.assess(makeBodyPose(0), 60, 0)
    expect(q.segmentSanityOk).toBe(true)
  })

  it('ignores segments whose endpoints are barely visible', () => {
    const assessor = newAssessor()
    const t = warmUp(assessor, 30)
    // Stretched thigh, but the knee is nearly invisible → depth cannot be
    // judged, so the segment is excluded rather than convicted.
    const occluded = makeBodyPose(t, (world) => {
      setW(world, PoseLandmark.LEFT_KNEE, 0.1, -0.6, 0, 0.2)
    })
    expect(assessor.assess(occluded, 60, t).segmentSanityOk).toBe(true)
  })
})

describe('MovementQualityAssessor — visibility', () => {
  it('reports the mean visibility of the measured joint triple', () => {
    const assessor = newAssessor()
    const pose = makeBodyPose(0, (world) => {
      setW(world, PoseLandmark.LEFT_SHOULDER, 0.2, 0.5, 0, 0.4)
      setW(world, PoseLandmark.LEFT_ELBOW, 0.2, 0.2, 0, 0.4)
      setW(world, PoseLandmark.LEFT_WRIST, 0.2, -0.1, 0, 0.4)
    })
    const q = assessor.assess(pose, 60, 0)
    expect(q.visibility).toBeCloseTo(0.4, 5)
    // Weight tracks visibility when every hard gate passes.
    expect(q.weight).toBeCloseTo(0.4, 5)
  })

  it('is unaffected by landmarks outside the measurement', () => {
    const assessor = newAssessor()
    const pose = makeBodyPose(0, (world) => {
      setW(world, PoseLandmark.RIGHT_ANKLE, -0.1, -0.8, 0, 0)
    })
    expect(assessor.assess(pose, 60, 0).visibility).toBe(1)
  })
})

describe('MovementQualityAssessor — velocity gate', () => {
  it('reports NaN velocity until two angle samples exist', () => {
    const assessor = newAssessor()
    const q = assessor.assess(makeBodyPose(0), 30, 0)
    expect(Number.isNaN(q.angularVelocityDegS)).toBe(true)
  })

  it('measures ramp velocity and detects the plateau as paused', () => {
    const assessor = newAssessor()
    // Ramp: 90 deg/s for 20 frames.
    let angle = 0
    let t = 0
    let q = assessor.assess(makeBodyPose(t), angle, t)
    for (let i = 1; i <= 20; i++) {
      t = i * DT_MS
      angle = 90 * (t / 1000)
      q = assessor.assess(makeBodyPose(t), angle, t)
    }
    expect(q.angularVelocityDegS).toBeCloseTo(90, 0)
    expect(q.paused).toBe(false)

    // Plateau: hold the final angle. Paused must only fire once stillness
    // has been SUSTAINED — a single zero-velocity frame is a turning point.
    const plateauStart = t + DT_MS
    let firstPausedAt: number | null = null
    for (let i = 0; i < 15; i++) {
      const tp = plateauStart + i * DT_MS
      q = assessor.assess(makeBodyPose(tp), angle, tp)
      expect(Math.abs(q.angularVelocityDegS)).toBeLessThan(DEFAULT_SETTINGS.pauseVelocityDegS)
      if (q.paused && firstPausedAt === null) firstPausedAt = tp
    }
    expect(q.paused).toBe(true)
    expect(firstPausedAt).not.toBeNull()
    expect((firstPausedAt as number) - plateauStart).toBeGreaterThanOrEqual(PAUSE_SUSTAIN_MS - DT_MS)
  })

  it('breaks the pause streak when the joint moves again', () => {
    const assessor = newAssessor()
    let t = warmUp(assessor, 20, 60) // long steady hold → paused
    expect(assessor.assess(makeBodyPose(t), 60, t).paused).toBe(true)
    // A fast move breaks the streak immediately.
    t += DT_MS
    const q = assessor.assess(makeBodyPose(t), 75, t)
    expect(q.paused).toBe(false)
  })
})

describe('MovementQualityAssessor — outlier rejection & weighting', () => {
  it('zeroes the weight of a statistical outlier and recovers immediately', () => {
    const assessor = newAssessor()
    const rand = seededRandom(7)
    let t = 0
    for (let i = 0; i < 30; i++) {
      t = i * DT_MS
      assessor.assess(makeBodyPose(t), 60 + (rand() * 2 - 1) * 0.3, t)
    }

    // A 40-degree spike is a glitch, not a reading.
    t += DT_MS
    const spike = assessor.assess(makeBodyPose(t), 100, t)
    expect(spike.segmentSanityOk).toBe(true)
    expect(spike.weight).toBe(0)

    // The spike was never admitted to the window, so normal frames pass.
    t += DT_MS
    const next = assessor.assess(makeBodyPose(t), 60, t)
    expect(next.weight).toBeGreaterThan(0)
  })

  it('returns weight 0 and NaN velocity when no angle is fed', () => {
    const assessor = newAssessor()
    warmUp(assessor, 5, 60)
    const q = assessor.assess(makeBodyPose(200), null, 200)
    expect(q.weight).toBe(0)
    expect(Number.isNaN(q.angularVelocityDegS)).toBe(true)
    expect(q.paused).toBe(false)
  })

  it('scores an absent pose as unusable without crashing', () => {
    const assessor = newAssessor()
    const absent: PoseResult = { world: [], screen: [], timestampMs: 0, present: false }
    const q = assessor.assess(absent, null, 0)
    expect(q.visibility).toBe(0)
    expect(q.weight).toBe(0)
  })

  it('reset() clears the running state', () => {
    const assessor = newAssessor()
    const t = warmUp(assessor, 30, 60)
    assessor.reset()
    // Post-reset the median is cold again: a stretched thigh is NOT flagged
    // (no baseline) and velocity restarts at NaN.
    const stretched = makeBodyPose(t, (world) => {
      setW(world, PoseLandmark.LEFT_KNEE, 0.1, -0.6, 0)
    })
    const q = assessor.assess(stretched, 60, t)
    expect(q.segmentSanityOk).toBe(true)
    expect(Number.isNaN(q.angularVelocityDegS)).toBe(true)
  })
})
