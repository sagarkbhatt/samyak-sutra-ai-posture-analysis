import { describe, it, expect } from 'vitest'
import { standingPose, hide, PoseLandmark } from './fixtures'
import { captureNeutral } from '../neutralZero'

describe('captureNeutral', () => {
  it('recovers the neutral elbow offset (median) from a stream with known bias', () => {
    // Elbow held at 165° ± noise; the median over frames (and both arms) is 165.
    const deltas = [-2, 1, 0, 2, -1]
    const frames = deltas.map((d, i) =>
      standingPose({ elbowAngleDeg: 165 + d, timestampMs: i * 33 })
    )
    const neutral = captureNeutral(frames)
    expect(neutral).not.toBeNull()
    expect(neutral!.anglesById['elbow_flexion_extension']).toBeCloseTo(165, 1)
  })

  it('captures collinear leg joints at ~180° and covers many movements', () => {
    const frames = [0, 1, 2, 3, 4].map((i) => standingPose({ timestampMs: i * 33 }))
    const neutral = captureNeutral(frames)!
    // hip–knee–ankle are collinear in the fixture → interior knee angle 180°.
    expect(neutral.anglesById['knee_flexion_extension']).toBeCloseTo(180, 1)
    // A fully visible skeleton should yield offsets for most of the catalogue.
    expect(Object.keys(neutral.anglesById).length).toBeGreaterThan(5)
  })

  it('records the posture baseline at neutral', () => {
    const frames = [0, 1, 2].map((i) => standingPose({ timestampMs: i * 33 }))
    const neutral = captureNeutral(frames)!
    // The fixture stands perfectly level and symmetric.
    expect(neutral.postureBaseline.shoulderLevel).toBeCloseTo(0, 3)
    expect(neutral.postureBaseline.lateralNeckTilt).toBeCloseTo(0, 3)
    expect(neutral.postureBaseline.pelvicTilt).toBeCloseTo(0, 3)
    // CVA is defined and in a plausible neutral range.
    expect(neutral.postureBaseline.cva).toBeGreaterThan(0)
    expect(neutral.postureBaseline.cva).toBeLessThan(90)
  })

  it('skips movements whose landmarks are not visible', () => {
    const frames = [0, 1, 2, 3, 4].map((i) => {
      const pose = standingPose({ timestampMs: i * 33 })
      hide(pose, [
        PoseLandmark.LEFT_ANKLE,
        PoseLandmark.RIGHT_ANKLE,
        PoseLandmark.LEFT_FOOT_INDEX,
        PoseLandmark.RIGHT_FOOT_INDEX,
        PoseLandmark.LEFT_HEEL,
        PoseLandmark.RIGHT_HEEL
      ])
      return pose
    })
    const neutral = captureNeutral(frames)!
    expect(neutral.anglesById['ankle_dorsi_plantarflexion']).toBeUndefined()
    // Untouched joints are still captured.
    expect(neutral.anglesById['elbow_flexion_extension']).toBeDefined()
  })

  it('returns null when frames are unusable', () => {
    expect(captureNeutral([])).toBeNull()
    const absent = { ...standingPose(), present: false }
    expect(captureNeutral([absent, absent, absent])).toBeNull()
    // Fewer than the minimum usable frames.
    expect(captureNeutral([standingPose()])).toBeNull()
  })

  it('confidence is high for a still capture and drops when the patient moves', () => {
    const still = [0, 1, 2, 3, 4].map((i) => standingPose({ timestampMs: i * 33 }))
    const moving = [0, 1, 2, 3, 4].map((i) =>
      standingPose({
        timestampMs: i * 33,
        mutate: (world) => {
          for (const lm of world) lm.x += (i % 2) * 0.04 // 4 cm sway per frame
        }
      })
    )
    const stillNeutral = captureNeutral(still)!
    const movingNeutral = captureNeutral(moving)!
    expect(stillNeutral.confidence).toBeGreaterThan(0.9)
    expect(movingNeutral.confidence).toBeLessThan(stillNeutral.confidence)
  })
})
