import { describe, it, expect } from 'vitest'
import { makePose, setW, PoseLandmark } from './fixtures'
import { buildBodyFrame } from '../bodyFrame'
import { decomposeMovement, primaryAngle } from '../planeDecomp'
import type { MovementDef } from '../../../shared/types'

/** Standing patient: up=+Y, right-hip→left-hip=+X, ap = up×ml = (0,0,-1). */
function baseWorld(w: import('../../../shared/types').WorldLandmark[]) {
  setW(w, PoseLandmark.LEFT_HIP, 0.1, 0, 0)
  setW(w, PoseLandmark.RIGHT_HIP, -0.1, 0, 0)
  setW(w, PoseLandmark.LEFT_SHOULDER, 0.1, 0.5, 0)
  setW(w, PoseLandmark.RIGHT_SHOULDER, -0.1, 0.5, 0)
}

const shoulderFlexion: MovementDef = {
  id: 'shoulder_flexion',
  region: 'shoulder',
  label: 'Flexion',
  plane: 'sagittal',
  requiredView: 'side',
  sides: ['left', 'right'],
  instruction: '',
  targetRom: [0, 170],
  reliability: 'high',
  kind: 'rom',
  joints: {
    left: { vertex: PoseLandmark.LEFT_SHOULDER, a: PoseLandmark.LEFT_HIP, b: PoseLandmark.LEFT_ELBOW },
    right: { vertex: PoseLandmark.RIGHT_SHOULDER, a: PoseLandmark.RIGHT_HIP, b: PoseLandmark.RIGHT_ELBOW }
  }
}

describe('decomposeMovement — plane-aware, not camera-aware', () => {
  it('pure sagittal flexion: arm forward (−Z = anterior) reads on the sagittal plane', () => {
    const pose = makePose((w) => {
      baseWorld(w)
      // Elbow directly anterior of shoulder (forward = -Z), same height.
      setW(w, PoseLandmark.LEFT_ELBOW, 0.1, 0.5, -0.3)
    })
    const frame = buildBodyFrame(pose)!
    const planes = decomposeMovement(pose, frame, shoulderFlexion, 'left')!
    // seg = shoulder→elbow = (0,0,-1). up=0, ap=+1 → sagittal = atan2(1,0)=90.
    expect(Math.abs(planes.sagittal)).toBeCloseTo(90, 3)
    expect(planes.frontal).toBeCloseTo(0, 3)
  })

  it('pure frontal abduction: arm out to the side reads on the frontal plane', () => {
    const pose = makePose((w) => {
      baseWorld(w)
      // Elbow directly lateral (left = +X) of shoulder, same height.
      setW(w, PoseLandmark.LEFT_ELBOW, 0.4, 0.5, 0)
    })
    const frame = buildBodyFrame(pose)!
    const planes = decomposeMovement(pose, frame, shoulderFlexion, 'left')!
    // seg = (+1,0,0). up=0, ml=+1 → frontal = atan2(1,0)=90.
    expect(Math.abs(planes.frontal)).toBeCloseTo(90, 3)
    expect(planes.sagittal).toBeCloseTo(0, 3)
  })

  it('arm at rest (down along −up) reads 180° in sagittal/frontal (anti-parallel to up)', () => {
    const pose = makePose((w) => {
      baseWorld(w)
      setW(w, PoseLandmark.LEFT_ELBOW, 0.1, 0.1, 0) // straight below shoulder
    })
    const frame = buildBodyFrame(pose)!
    const planes = decomposeMovement(pose, frame, shoulderFlexion, 'left')!
    // seg = (0,-1,0): up=-1, ap=0, ml=0. atan2(0,-1)=180 in both planes; the
    // clinically-meaningful excursion comes from primaryAngle (goniometric),
    // which reads ~0 here (see primaryAngle tests below).
    expect(Math.abs(planes.sagittal)).toBeCloseTo(180, 3)
    expect(Math.abs(planes.frontal)).toBeCloseTo(180, 3)
  })

  it('returns null when the moving segment is occluded', () => {
    const pose = makePose((w) => {
      baseWorld(w)
      setW(w, PoseLandmark.LEFT_ELBOW, 0.1, 0.5, -0.3, 0.1)
    })
    const frame = buildBodyFrame(pose)!
    expect(decomposeMovement(pose, frame, shoulderFlexion, 'left')).toBeNull()
  })
})

describe('primaryAngle — goniometric interior angle', () => {
  it('arm straight down alongside trunk ≈ 0° flexion (hip-shoulder-elbow colinear)', () => {
    const pose = makePose((w) => {
      baseWorld(w)
      // Elbow straight below the shoulder → hip & elbow on the same vertical
      // line through the shoulder → interior angle at shoulder ≈ 0°.
      setW(w, PoseLandmark.LEFT_ELBOW, 0.1, 0.2, 0)
    })
    const frame = buildBodyFrame(pose)
    const a = primaryAngle(pose, frame, shoulderFlexion, 'left')!
    expect(a).toBeCloseTo(0, 2)
  })

  it('arm raised forward to 90° gives interior angle ≈ 90°', () => {
    const pose = makePose((w) => {
      baseWorld(w)
      // hip is straight below shoulder (0,-1 dir); elbow straight forward (-Z).
      setW(w, PoseLandmark.LEFT_ELBOW, 0.1, 0.5, -0.3)
    })
    const frame = buildBodyFrame(pose)
    const a = primaryAngle(pose, frame, shoulderFlexion, 'left')!
    expect(a).toBeCloseTo(90, 2)
  })

  it('returns null when landmarks missing', () => {
    const pose = makePose((w) => {
      baseWorld(w)
      setW(w, PoseLandmark.LEFT_ELBOW, 0.1, 0.5, -0.3, 0.0)
    })
    const frame = buildBodyFrame(pose)
    expect(primaryAngle(pose, frame, shoulderFlexion, 'left')).toBeNull()
  })
})
