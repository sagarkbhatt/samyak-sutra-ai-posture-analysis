import { describe, it, expect } from 'vitest'
import { makePose, setW, setS, PoseLandmark } from './fixtures'
import { buildBodyFrame } from '../bodyFrame'
import { getMeasure, getScan, deriveSkeleton } from '../measures'
import { craniovertebralAngle } from '../angles'
import type { PoseResult } from '../../../shared/types'

/** Standing patient facing the camera: up=+Y, right-hip→left-hip=+X, ap=−Z. */
function setStanding(w: Parameters<Parameters<typeof makePose>[0]>[0]): void {
  setW(w, PoseLandmark.LEFT_HIP, 0.15, 0, 0)
  setW(w, PoseLandmark.RIGHT_HIP, -0.15, 0, 0)
  setW(w, PoseLandmark.LEFT_SHOULDER, 0.2, 0.5, 0)
  setW(w, PoseLandmark.RIGHT_SHOULDER, -0.2, 0.5, 0)
}

function frameOf(pose: PoseResult) {
  const frame = buildBodyFrame(pose)
  expect(frame).not.toBeNull()
  return frame
}

describe('measure registry', () => {
  it('resolves every registered measure and scan by name', () => {
    for (const name of [
      'cva',
      'shoulder_horizontal',
      'shoulder_rotation_elbow90',
      'wrist_flexion',
      'wrist_deviation',
      'trunk_rotation',
      'hip_rotation_seated',
      'ankle_inversion_eversion',
      'squat_knee_angle',
      'sts_hip_angle',
      'balance_sway',
      'pelvic_drop'
    ]) {
      expect(getMeasure(name), `measure "${name}"`).toBeDefined()
    }
    expect(getScan('sagittal_profile')).toBeDefined()
    expect(getScan('frontal_posture')).toBeDefined()
    expect(getMeasure(undefined)).toBeUndefined()
    expect(getMeasure('nonexistent')).toBeUndefined()
    expect(getScan('nonexistent')).toBeUndefined()
  })

  it('cva measure matches craniovertebralAngle', () => {
    const pose = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_SHOULDER, 0.5, 0.6)
      setS(s, PoseLandmark.LEFT_EAR, 0.6, 0.5)
    })
    const cva = getMeasure('cva')!(pose, null, 'center')
    expect(cva).toBeCloseTo(craniovertebralAngle(pose)!, 6)
    expect(cva).toBeCloseTo(45, 3)
  })
})

describe('shoulder measures (transverse plane)', () => {
  it('horizontal adduction of 30° from the lateral position', () => {
    const pose = makePose((w) => {
      setStanding(w)
      // Upper arm at shoulder height, swept 30° anteriorly from straight-lateral.
      const c = Math.cos((30 * Math.PI) / 180)
      const s30 = Math.sin((30 * Math.PI) / 180)
      setW(w, PoseLandmark.LEFT_ELBOW, 0.2 + 0.3 * c, 0.5, -0.3 * s30)
    })
    const deg = getMeasure('shoulder_horizontal')!(pose, frameOf(pose), 'left')
    expect(deg).toBeCloseTo(30, 3)
  })

  it('external rotation of 25° with the forearm from anterior', () => {
    const pose = makePose((w) => {
      setStanding(w)
      setW(w, PoseLandmark.LEFT_ELBOW, 0.2, 0.2, 0)
      const c = Math.cos((25 * Math.PI) / 180)
      const s25 = Math.sin((25 * Math.PI) / 180)
      setW(w, PoseLandmark.LEFT_WRIST, 0.2 + 0.3 * s25, 0.2, -0.3 * c)
    })
    const deg = getMeasure('shoulder_rotation_elbow90')!(pose, frameOf(pose), 'left')
    expect(deg).toBeCloseTo(25, 3)
  })

  it('returns null without a body frame', () => {
    const pose = makePose((w) => setStanding(w))
    expect(getMeasure('shoulder_horizontal')!(pose, null, 'left')).toBeNull()
  })
})

describe('wrist angulation (coarse)', () => {
  it('45° hand-on-forearm bend', () => {
    const pose = makePose((w) => {
      setStanding(w)
      setW(w, PoseLandmark.LEFT_ELBOW, 0.2, 0.3, 0)
      setW(w, PoseLandmark.LEFT_WRIST, 0.5, 0.3, 0)
      const c = 0.1 * Math.cos((45 * Math.PI) / 180)
      const s45 = 0.1 * Math.sin((45 * Math.PI) / 180)
      setW(w, PoseLandmark.LEFT_INDEX, 0.5 + c, 0.3 - s45, 0)
      setW(w, PoseLandmark.LEFT_PINKY, 0.5 + c, 0.3 - s45, 0)
    })
    expect(getMeasure('wrist_flexion')!(pose, null, 'left')).toBeCloseTo(45, 3)
    // Same implementation serves radial/ulnar deviation.
    expect(getMeasure('wrist_deviation')!(pose, null, 'left')).toBeCloseTo(45, 3)
  })

  it('null when the hand landmarks are occluded', () => {
    const pose = makePose((w) => {
      setStanding(w)
      setW(w, PoseLandmark.LEFT_ELBOW, 0.2, 0.3, 0)
      setW(w, PoseLandmark.LEFT_WRIST, 0.5, 0.3, 0)
      setW(w, PoseLandmark.LEFT_INDEX, 0.6, 0.2, 0, 0.1)
      setW(w, PoseLandmark.LEFT_PINKY, 0.6, 0.2, 0, 0.1)
    })
    expect(getMeasure('wrist_flexion')!(pose, null, 'left')).toBeNull()
  })
})

describe('trunk rotation', () => {
  it('signed 30° twist of the shoulder line over the hip line', () => {
    const pose = makePose((w) => {
      setW(w, PoseLandmark.LEFT_HIP, 0.15, 0, 0)
      setW(w, PoseLandmark.RIGHT_HIP, -0.15, 0, 0)
      const c = 0.2 * Math.cos((30 * Math.PI) / 180)
      const s30 = 0.2 * Math.sin((30 * Math.PI) / 180)
      setW(w, PoseLandmark.LEFT_SHOULDER, c, 0.5, -s30)
      setW(w, PoseLandmark.RIGHT_SHOULDER, -c, 0.5, s30)
    })
    const deg = getMeasure('trunk_rotation')!(pose, frameOf(pose), 'left')
    expect(Math.abs(deg!)).toBeCloseTo(30, 3)
  })
})

describe('hip rotation (seated) and ankle inversion/eversion', () => {
  it('20° mediolateral shank swing from vertical', () => {
    const pose = makePose((w) => {
      setStanding(w)
      setW(w, PoseLandmark.LEFT_KNEE, 0.15, -0.4, -0.3)
      const m = 0.4 * Math.sin((20 * Math.PI) / 180)
      const d = 0.4 * Math.cos((20 * Math.PI) / 180)
      setW(w, PoseLandmark.LEFT_ANKLE, 0.15 + m, -0.4 - d, -0.3)
    })
    const deg = getMeasure('hip_rotation_seated')!(pose, frameOf(pose), 'left')
    expect(deg).toBeCloseTo(20, 3)
  })

  it('20° mediolateral swing of the foot long axis', () => {
    const pose = makePose((w) => {
      setStanding(w)
      setW(w, PoseLandmark.LEFT_HEEL, 0.15, -0.8, 0)
      const m = 0.2 * Math.sin((20 * Math.PI) / 180)
      const a = 0.2 * Math.cos((20 * Math.PI) / 180)
      setW(w, PoseLandmark.LEFT_FOOT_INDEX, 0.15 + m, -0.8, -a)
    })
    const deg = getMeasure('ankle_inversion_eversion')!(pose, frameOf(pose), 'left')
    expect(deg).toBeCloseTo(20, 3)
  })

  it('null when the heel is occluded', () => {
    const pose = makePose((w) => {
      setStanding(w)
      setW(w, PoseLandmark.LEFT_HEEL, 0.15, -0.8, 0, 0.1)
      setW(w, PoseLandmark.LEFT_FOOT_INDEX, 0.2, -0.8, -0.2)
    })
    expect(getMeasure('ankle_inversion_eversion')!(pose, frameOf(pose), 'left')).toBeNull()
  })
})

describe('functional measures', () => {
  it('squat_knee_angle: center = mean of both knees', () => {
    const pose = makePose((w) => {
      setStanding(w)
      // Left knee bent to 90°.
      setW(w, PoseLandmark.LEFT_KNEE, 0.15, -0.45, 0)
      setW(w, PoseLandmark.LEFT_ANKLE, 0.15, -0.45, -0.45)
      // Right leg straight (180°).
      setW(w, PoseLandmark.RIGHT_KNEE, -0.15, -0.45, 0)
      setW(w, PoseLandmark.RIGHT_ANKLE, -0.15, -0.9, 0)
    })
    expect(getMeasure('squat_knee_angle')!(pose, null, 'center')).toBeCloseTo(135, 3)
    expect(getMeasure('squat_knee_angle')!(pose, null, 'left')).toBeCloseTo(90, 3)
    expect(getMeasure('squat_knee_angle')!(pose, null, 'right')).toBeCloseTo(180, 3)
  })

  it('sts_hip_angle: seated 90° hip; falls back to the visible side', () => {
    const pose = makePose((w) => {
      setW(w, PoseLandmark.LEFT_SHOULDER, 0.15, 0.5, 0)
      setW(w, PoseLandmark.LEFT_HIP, 0.15, 0, 0)
      setW(w, PoseLandmark.LEFT_KNEE, 0.15, 0, -0.4)
      // Right chain occluded.
      setW(w, PoseLandmark.RIGHT_SHOULDER, -0.15, 0.5, 0, 0.1)
      setW(w, PoseLandmark.RIGHT_HIP, -0.15, 0, 0, 0.1)
      setW(w, PoseLandmark.RIGHT_KNEE, -0.15, 0, -0.4, 0.1)
    })
    expect(getMeasure('sts_hip_angle')!(pose, null, 'center')).toBeCloseTo(90, 3)
  })

  it('balance_sway: 0 when the pelvis is over the stance ankle, signed when displaced', () => {
    const centered = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_HIP, 0.55, 0.5)
      setS(s, PoseLandmark.RIGHT_HIP, 0.45, 0.5)
      setS(s, PoseLandmark.LEFT_ANKLE, 0.5, 0.9)
    })
    expect(getMeasure('balance_sway')!(centered, null, 'left')).toBeCloseTo(0, 4)

    const swayed = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_HIP, 0.65, 0.5)
      setS(s, PoseLandmark.RIGHT_HIP, 0.55, 0.5)
      setS(s, PoseLandmark.LEFT_ANKLE, 0.5, 0.9)
    })
    // hipMid dx = +0.1 over dyUp = 0.4 → atan2(0.1, 0.4) ≈ 14.04°.
    expect(getMeasure('balance_sway')!(swayed, null, 'left')).toBeCloseTo(14.036, 2)
  })

  it('pelvic_drop: positive when the hip opposite the stance leg drops', () => {
    const pose = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_HIP, 0.6, 0.45) // left hip higher
      setS(s, PoseLandmark.RIGHT_HIP, 0.4, 0.5) // right hip lower
    })
    const drop = getMeasure('pelvic_drop')!
    expect(drop(pose, null, 'left')).toBeCloseTo(14.036, 2) // stance left → right drops
    expect(drop(pose, null, 'right')).toBeCloseTo(-14.036, 2)
  })
})

describe('posture scans', () => {
  it('sagittal_profile reports all four metrics on a neutral side view', () => {
    const pose = makePose((w, s) => {
      // World: neutral upright — ear over shoulder over hip (collinear
      // vertical chain per side), knee straight under the pelvis centre.
      setW(w, PoseLandmark.LEFT_EAR, 0.15, 0.7, 0)
      setW(w, PoseLandmark.RIGHT_EAR, -0.15, 0.7, 0)
      setW(w, PoseLandmark.LEFT_SHOULDER, 0.15, 0.45, 0)
      setW(w, PoseLandmark.RIGHT_SHOULDER, -0.15, 0.45, 0)
      setW(w, PoseLandmark.LEFT_HIP, 0.15, 0, 0)
      setW(w, PoseLandmark.RIGHT_HIP, -0.15, 0, 0)
      setW(w, PoseLandmark.LEFT_KNEE, 0, -0.45, 0)
      // Screen: side view, ear up-and-forward of the shoulder by equal parts.
      setS(s, PoseLandmark.LEFT_SHOULDER, 0.5, 0.6)
      setS(s, PoseLandmark.RIGHT_SHOULDER, 0.5, 0.6)
      setS(s, PoseLandmark.LEFT_EAR, 0.6, 0.5)
      setS(s, PoseLandmark.RIGHT_EAR, 0.6, 0.5)
      setS(s, PoseLandmark.LEFT_HIP, 0.5, 0.9)
      setS(s, PoseLandmark.RIGHT_HIP, 0.5, 0.9)
    })
    const metrics = getScan('sagittal_profile')!(pose, null)!
    expect(metrics).not.toBeNull()
    expect(metrics.cva).toBeCloseTo(45, 2)
    // Ear directly above shoulder above hip in world space → no protraction,
    // vertical trunk → no kyphotic lean, straight hip → no lordosis proxy.
    expect(metrics.protraction).toBeCloseTo(0, 2)
    expect(metrics.kyphosis_proxy).toBeCloseTo(0, 2)
    expect(metrics.lordosis_proxy).toBeCloseTo(0, 2)
  })

  it('frontal_posture reports level metrics for a symmetric stance', () => {
    const pose = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_SHOULDER, 0.6, 0.35)
      setS(s, PoseLandmark.RIGHT_SHOULDER, 0.4, 0.35)
      setS(s, PoseLandmark.LEFT_HIP, 0.55, 0.6)
      setS(s, PoseLandmark.RIGHT_HIP, 0.45, 0.6)
      setS(s, PoseLandmark.LEFT_EAR, 0.55, 0.2)
      setS(s, PoseLandmark.RIGHT_EAR, 0.45, 0.2)
    })
    const metrics = getScan('frontal_posture')!(pose, null)!
    expect(metrics).not.toBeNull()
    expect(metrics.shoulder_level).toBeCloseTo(0, 4)
    expect(metrics.pelvic_obliquity).toBeCloseTo(0, 4)
    expect(metrics.head_tilt).toBeCloseTo(0, 4)
    expect(metrics.lateral_spine).toBeCloseTo(0, 4)
  })

  it('frontal_posture flags a dropped shoulder', () => {
    const pose = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_SHOULDER, 0.6, 0.3) // left higher
      setS(s, PoseLandmark.RIGHT_SHOULDER, 0.4, 0.4)
      setS(s, PoseLandmark.LEFT_HIP, 0.55, 0.6)
      setS(s, PoseLandmark.RIGHT_HIP, 0.45, 0.6)
    })
    const metrics = getScan('frontal_posture')!(pose, null)!
    expect(metrics.shoulder_level).toBeGreaterThan(20)
  })
})

describe('deriveSkeleton (Part E-overlay)', () => {
  const MIN_VIS = 0.5

  it('derives all points + 3 segments when sources are visible', () => {
    const pose = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_EAR, 0.55, 0.2)
      setS(s, PoseLandmark.RIGHT_EAR, 0.45, 0.2)
      setS(s, PoseLandmark.LEFT_SHOULDER, 0.6, 0.4)
      setS(s, PoseLandmark.RIGHT_SHOULDER, 0.4, 0.4)
      setS(s, PoseLandmark.LEFT_HIP, 0.55, 0.8)
      setS(s, PoseLandmark.RIGHT_HIP, 0.45, 0.8)
    })
    const d = deriveSkeleton(pose, MIN_VIS)
    expect(d.earMid).toEqual(expect.objectContaining({ x: 0.5, y: 0.2 }))
    expect(d.shoulderMid).toEqual(expect.objectContaining({ x: 0.5, y: 0.4 }))
    expect(d.hipMid).toEqual(expect.objectContaining({ x: 0.5, y: 0.8 }))
    // C7 proxy sits on the ear→shoulder line, at the shoulder end.
    expect(d.neckBase!.x).toBeCloseTo(0.5, 6)
    expect(d.neckBase!.y).toBeGreaterThan(0.3)
    expect(d.neckBase!.y).toBeLessThanOrEqual(0.4)
    expect(d.midTrunk!.x).toBeCloseTo(0.5, 6)
    expect(d.midTrunk!.y).toBeCloseTo(0.6, 6)
    expect(d.segments).toEqual([
      ['earMid', 'shoulderMid'],
      ['shoulderMid', 'midTrunk'],
      ['midTrunk', 'hipMid']
    ])
  })

  it('drops the neck when the ears are occluded, keeping the spine midline', () => {
    const pose = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_EAR, 0.55, 0.2, 0.2)
      setS(s, PoseLandmark.RIGHT_EAR, 0.45, 0.2, 0.2)
      setS(s, PoseLandmark.LEFT_SHOULDER, 0.6, 0.4)
      setS(s, PoseLandmark.RIGHT_SHOULDER, 0.4, 0.4)
      setS(s, PoseLandmark.LEFT_HIP, 0.55, 0.8)
      setS(s, PoseLandmark.RIGHT_HIP, 0.45, 0.8)
    })
    const d = deriveSkeleton(pose, MIN_VIS)
    expect(d.earMid).toBeNull()
    expect(d.neckBase).toBeNull()
    expect(d.shoulderMid).not.toBeNull()
    expect(d.segments).toEqual([
      ['shoulderMid', 'midTrunk'],
      ['midTrunk', 'hipMid']
    ])
  })

  it('drops the spine when the hips are occluded, keeping the neck', () => {
    const pose = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_HIP, 0.55, 0.8, 0.2)
      setS(s, PoseLandmark.RIGHT_HIP, 0.45, 0.8, 0.2)
    })
    const d = deriveSkeleton(pose, MIN_VIS)
    expect(d.hipMid).toBeNull()
    expect(d.midTrunk).toBeNull()
    expect(d.earMid).not.toBeNull()
    expect(d.neckBase).not.toBeNull()
    expect(d.segments).toEqual([['earMid', 'shoulderMid']])
  })

  it('returns the empty skeleton when no pose is present', () => {
    const d = deriveSkeleton(makePose(() => {}, false), MIN_VIS)
    expect(d.earMid).toBeNull()
    expect(d.shoulderMid).toBeNull()
    expect(d.neckBase).toBeNull()
    expect(d.midTrunk).toBeNull()
    expect(d.hipMid).toBeNull()
    expect(d.segments).toEqual([])
  })
})
