import { describe, it, expect } from 'vitest'
import { makePose, setW, setS, PoseLandmark } from '../../pose/__tests__/fixtures'
import { buildBodyFrame } from '../../pose/bodyFrame'
import { getMovement } from '../../../shared/config/config'
import type { CompensationRule, MovementDef, Observation } from '../../../shared/types'
import type { FrameQuality } from '../../../shared/pipeline'
import { computeAsymmetry, computeNormative, computeQuality, evaluateCompensations } from '../index'
import type { QualitySample } from '../index'

/* ---------- helpers ---------- */

function makeObs(excursion: number, movement: MovementDef): Observation {
  return {
    region: movement.region,
    side: null,
    movement: movement.label,
    plane: movement.plane,
    view_used: movement.requiredView,
    reps: 1,
    rom_min: 0,
    rom_max: excursion,
    excursion,
    target_rom: movement.targetRom,
    reliability: movement.reliability,
    quality_flags: []
  }
}

const OK_FRAME: FrameQuality = {
  visibility: 1,
  segmentSanityOk: true,
  angularVelocityDegS: 0,
  paused: false,
  weight: 1
}

/** Sample a stream of angles at ~30fps into QualitySamples. */
function toSamples(angles: number[]): QualitySample[] {
  return angles.map((angleDeg, i) => ({
    angleDeg,
    timestampMs: i * (1000 / 30),
    quality: OK_FRAME
  }))
}

/* ---------- computeNormative ---------- */

describe('computeNormative', () => {
  const shoulderFlexion = getMovement('shoulder_flexion')!

  it('uses the age-degraded 65+ band', () => {
    const res = computeNormative(makeObs(132, shoulderFlexion), shoulderFlexion, 70, 'male')
    expect(res.pct).toBeCloseTo((132 / 165) * 100, 4)
    expect(res.deficitDeg).toBeCloseTo(33, 4)
  })

  it('uses the general band for younger adults', () => {
    const res = computeNormative(makeObs(90, shoulderFlexion), shoulderFlexion, 30, 'female')
    expect(res.pct).toBeCloseTo(50, 4)
    expect(res.deficitDeg).toBeCloseTo(90, 4)
  })

  it('never reports a negative deficit and does not clamp pct', () => {
    const res = computeNormative(makeObs(190, shoulderFlexion), shoulderFlexion, 30, null)
    expect(res.pct).toBeGreaterThan(100)
    expect(res.deficitDeg).toBe(0)
  })

  it('falls back to the movement targetRom when no normative row matches', () => {
    const custom: MovementDef = {
      id: 'nonexistent_movement',
      region: 'knee',
      label: 'Custom',
      plane: 'sagittal',
      requiredView: 'side',
      sides: [],
      instruction: 'n/a',
      targetRom: [0, 100],
      reliability: 'medium',
      kind: 'rom',
      joints: {}
    }
    const res = computeNormative(makeObs(50, custom), custom, 30, 'male')
    expect(res.pct).toBeCloseTo(50, 4)
    expect(res.deficitDeg).toBeCloseTo(50, 4)
  })

  it('returns nulls for static posture readings', () => {
    const cva = getMovement('neck_forward_head_cva')!
    const res = computeNormative(makeObs(2, cva), cva, 30, 'male')
    expect(res.pct).toBeNull()
    expect(res.deficitDeg).toBeNull()
  })
})

/* ---------- computeAsymmetry ---------- */

describe('computeAsymmetry', () => {
  const knee = getMovement('knee_flexion_extension')!

  it('|L−R| / max × 100 on excursion', () => {
    expect(computeAsymmetry(makeObs(100, knee), makeObs(80, knee))).toBeCloseTo(20, 4)
    expect(computeAsymmetry(makeObs(80, knee), makeObs(100, knee))).toBeCloseTo(20, 4)
    expect(computeAsymmetry(makeObs(90, knee), makeObs(90, knee))).toBeCloseTo(0, 4)
  })

  it('null when a side is missing or nothing moved', () => {
    expect(computeAsymmetry(null, makeObs(80, knee))).toBeNull()
    expect(computeAsymmetry(makeObs(80, knee), null)).toBeNull()
    expect(computeAsymmetry(makeObs(0, knee), makeObs(0, knee))).toBeNull()
  })
})

/* ---------- evaluateCompensations ---------- */

const RULES: CompensationRule[] = [
  {
    id: 'lean',
    movementIds: ['shoulder_abduction'],
    label: 'Trunk lean',
    metric: 'trunk_lean_deg',
    thresholdDeg: 8
  },
  {
    id: 'twist',
    movementIds: ['neck_rotation'],
    label: 'Trunk rotation',
    metric: 'trunk_rotation_deg',
    thresholdDeg: 10
  },
  {
    id: 'hike',
    movementIds: ['hip_flexion'],
    label: 'Pelvic hike',
    metric: 'pelvic_hike_deg',
    thresholdDeg: 6
  },
  {
    id: 'drop',
    movementIds: ['trendelenburg'],
    label: 'Pelvic drop',
    metric: 'pelvic_drop_deg',
    thresholdDeg: 5
  },
  {
    id: 'shrug',
    movementIds: ['shoulder_abduction'],
    label: 'Shoulder hike',
    metric: 'shoulder_hike_deg',
    thresholdDeg: 6
  },
  {
    id: 'valgus',
    movementIds: ['squat_depth_symmetry'],
    label: 'Knee valgus',
    metric: 'knee_valgus_deg',
    thresholdDeg: 10
  }
]

describe('evaluateCompensations', () => {
  it('trunk lean + pelvic/shoulder line tilts from screen landmarks', () => {
    const pose = makePose((_w, s) => {
      // Trunk leaning toward +x: shoulder-mid displaced over hip-mid.
      setS(s, PoseLandmark.LEFT_SHOULDER, 0.65, 0.3)
      setS(s, PoseLandmark.RIGHT_SHOULDER, 0.55, 0.3)
      setS(s, PoseLandmark.LEFT_HIP, 0.55, 0.6)
      setS(s, PoseLandmark.RIGHT_HIP, 0.45, 0.6)
    })
    const out = evaluateCompensations(pose, null, RULES, 'left')
    // dx 0.1 over dyUp 0.3 → ≈ 18.43° of lateral trunk lean.
    expect(out.lean).toBeCloseTo(18.43, 1)
    // Level lines → zero hike/drop.
    expect(out.hike).toBeCloseTo(0, 4)
    expect(out.drop).toBeCloseTo(0, 4)
    expect(out.shrug).toBeCloseTo(0, 4)
  })

  it('pelvic hike is signed by the moving side', () => {
    const pose = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_HIP, 0.6, 0.45) // left hip higher
      setS(s, PoseLandmark.RIGHT_HIP, 0.4, 0.5)
    })
    const leftOut = evaluateCompensations(pose, null, RULES, 'left')
    const rightOut = evaluateCompensations(pose, null, RULES, 'right')
    expect(leftOut.hike).toBeCloseTo(14.036, 2)
    expect(rightOut.hike).toBeCloseTo(-14.036, 2)
    // Drop shares the geometry (stance-side-up = contralateral drop).
    expect(leftOut.drop).toBeCloseTo(14.036, 2)
  })

  it('trunk rotation uses the body frame (transverse plane)', () => {
    const pose = makePose((w) => {
      setW(w, PoseLandmark.LEFT_HIP, 0.15, 0, 0)
      setW(w, PoseLandmark.RIGHT_HIP, -0.15, 0, 0)
      const c = 0.2 * Math.cos((30 * Math.PI) / 180)
      const s30 = 0.2 * Math.sin((30 * Math.PI) / 180)
      setW(w, PoseLandmark.LEFT_SHOULDER, c, 0.5, -s30)
      setW(w, PoseLandmark.RIGHT_SHOULDER, -c, 0.5, s30)
    })
    const frame = buildBodyFrame(pose)!
    const out = evaluateCompensations(pose, frame, RULES, 'center')
    expect(Math.abs(out.twist)).toBeCloseTo(30, 2)
    // Without a frame the transverse metric is unavailable → omitted.
    expect(evaluateCompensations(pose, null, RULES, 'center').twist).toBeUndefined()
  })

  it('knee valgus: positive when the knee bows medially', () => {
    const pose = makePose((w) => {
      setW(w, PoseLandmark.LEFT_HIP, 0.15, 0, 0)
      setW(w, PoseLandmark.RIGHT_HIP, -0.15, 0, 0)
      setW(w, PoseLandmark.LEFT_SHOULDER, 0.2, 0.5, 0)
      setW(w, PoseLandmark.RIGHT_SHOULDER, -0.2, 0.5, 0)
      // Left knee collapsed toward the midline (valgus).
      setW(w, PoseLandmark.LEFT_KNEE, 0.05, -0.45, 0)
      setW(w, PoseLandmark.LEFT_ANKLE, 0.15, -0.9, 0)
    })
    const frame = buildBodyFrame(pose)!
    const out = evaluateCompensations(pose, frame, RULES, 'left')
    expect(out.valgus).toBeGreaterThan(20)
    expect(out.valgus).toBeLessThan(30)
  })

  it('omits metrics whose landmarks are occluded', () => {
    const pose = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_HIP, 0.55, 0.6, 0.1)
      setS(s, PoseLandmark.RIGHT_HIP, 0.45, 0.6, 0.1)
    })
    const out = evaluateCompensations(pose, null, RULES, 'left')
    expect(out.hike).toBeUndefined()
    expect(out.lean).toBeUndefined()
  })
})

/* ---------- computeQuality ---------- */

describe('computeQuality', () => {
  /** angles for `cycles` cosine reps of the given amplitudes at 30fps, 2s per rep. */
  function cycleStream(amplitudes: number[]): number[] {
    const angles: number[] = []
    const perCycle = 60 // 2 s at 30 fps
    for (const amp of amplitudes) {
      for (let i = 0; i < perCycle; i++) {
        angles.push((amp / 2) * (1 - Math.cos((2 * Math.PI * i) / perCycle)))
      }
    }
    angles.push(0)
    return angles
  }

  it('smooth motion scores high; tremor crushes the score', () => {
    const smooth = computeQuality(toSamples(cycleStream([90, 90, 90])))
    expect(smooth.smoothness).not.toBeNull()
    expect(smooth.smoothness!).toBeGreaterThan(0.2)
    expect(smooth.smoothness!).toBeLessThanOrEqual(1)

    const noisy = computeQuality(
      toSamples(cycleStream([90, 90, 90]).map((a, i) => a + 4 * Math.sin(i * 2.7)))
    )
    expect(noisy.smoothness).not.toBeNull()
    expect(noisy.smoothness!).toBeLessThan(smooth.smoothness!)
    expect(noisy.smoothness!).toBeLessThan(0.1)
  })

  it('identical reps → consistency ≈ 1; ragged reps score lower', () => {
    const consistent = computeQuality(toSamples(cycleStream([90, 90, 90])))
    expect(consistent.consistency).not.toBeNull()
    expect(consistent.consistency!).toBeGreaterThan(0.95)

    const ragged = computeQuality(toSamples(cycleStream([90, 55, 30])))
    expect(ragged.consistency).not.toBeNull()
    expect(ragged.consistency!).toBeLessThan(consistent.consistency!)
    expect(ragged.consistency!).toBeLessThan(0.9)
  })

  it('null when there is insufficient data', () => {
    const res = computeQuality(toSamples([10, 20, 30]))
    expect(res.smoothness).toBeNull()
    expect(res.consistency).toBeNull()
    const empty = computeQuality([])
    expect(empty.smoothness).toBeNull()
    expect(empty.consistency).toBeNull()
  })

  it('single rep → smoothness available but consistency null', () => {
    const res = computeQuality(toSamples(cycleStream([90])))
    expect(res.smoothness).not.toBeNull()
    expect(res.consistency).toBeNull()
  })
})
