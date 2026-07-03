import { describe, it, expect } from 'vitest'
import { makePose, setW, setS, PoseLandmark } from './fixtures'
import {
  jointAngle,
  craniovertebralAngle,
  shoulderLevelDeg,
  lateralNeckTiltDeg,
  pelvicTiltDeg
} from '../angles'

describe('jointAngle', () => {
  it('straight arm (shoulder-elbow-wrist collinear) = 180°', () => {
    // Elbow is the vertex; shoulder above, wrist below, all on the Y axis.
    const pose = makePose((w) => {
      setW(w, PoseLandmark.LEFT_SHOULDER, 0, 1, 0)
      setW(w, PoseLandmark.LEFT_ELBOW, 0, 0, 0)
      setW(w, PoseLandmark.LEFT_WRIST, 0, -1, 0)
    })
    const a = jointAngle(pose, {
      vertex: PoseLandmark.LEFT_ELBOW,
      a: PoseLandmark.LEFT_SHOULDER,
      b: PoseLandmark.LEFT_WRIST
    })
    expect(a).toBeCloseTo(180, 4)
  })

  it('right-angle elbow = 90°', () => {
    const pose = makePose((w) => {
      setW(w, PoseLandmark.LEFT_SHOULDER, 0, 1, 0) // up from elbow
      setW(w, PoseLandmark.LEFT_ELBOW, 0, 0, 0)
      setW(w, PoseLandmark.LEFT_WRIST, 1, 0, 0) // horizontal from elbow
    })
    const a = jointAngle(pose, {
      vertex: PoseLandmark.LEFT_ELBOW,
      a: PoseLandmark.LEFT_SHOULDER,
      b: PoseLandmark.LEFT_WRIST
    })
    expect(a).toBeCloseTo(90, 4)
  })

  it('returns null when a landmark is occluded', () => {
    const pose = makePose((w) => {
      setW(w, PoseLandmark.LEFT_SHOULDER, 0, 1, 0)
      setW(w, PoseLandmark.LEFT_ELBOW, 0, 0, 0)
      setW(w, PoseLandmark.LEFT_WRIST, 0, -1, 0, 0.1) // below minVisibility (0.5)
    })
    const a = jointAngle(pose, {
      vertex: PoseLandmark.LEFT_ELBOW,
      a: PoseLandmark.LEFT_SHOULDER,
      b: PoseLandmark.LEFT_WRIST
    })
    expect(a).toBeNull()
  })
})

describe('craniovertebralAngle (side view)', () => {
  it('45° when ear is equally forward and above the shoulder', () => {
    // Side view: ear sits up-and-forward of the shoulder by equal amounts.
    const pose = makePose((_w, s) => {
      setS(s, PoseLandmark.RIGHT_SHOULDER, 0.5, 0.6)
      setS(s, PoseLandmark.RIGHT_EAR, 0.6, 0.5) // +0.1 x (forward), -0.1 y (up)
      // Left side occluded (facing right side to camera)
      setS(s, PoseLandmark.LEFT_SHOULDER, 0.5, 0.6, 0.2)
      setS(s, PoseLandmark.LEFT_EAR, 0.5, 0.5, 0.2)
    }, true)
    // give world visibility for the chosen (right) pair
    const cva = craniovertebralAngle(pose)
    expect(cva).toBeCloseTo(45, 3)
  })

  it('smaller CVA for a more forward head', () => {
    // Head pushed far forward, little vertical rise → small CVA.
    const forward = makePose((_w, s) => {
      setS(s, PoseLandmark.RIGHT_SHOULDER, 0.5, 0.6)
      setS(s, PoseLandmark.RIGHT_EAR, 0.8, 0.55) // mostly forward, little up
      setS(s, PoseLandmark.LEFT_SHOULDER, 0.5, 0.6, 0.2) // occlude far side
      setS(s, PoseLandmark.LEFT_EAR, 0.5, 0.5, 0.2)
    })
    const upright = makePose((_w, s) => {
      setS(s, PoseLandmark.RIGHT_SHOULDER, 0.5, 0.6)
      setS(s, PoseLandmark.RIGHT_EAR, 0.55, 0.45) // mostly up, little forward
      setS(s, PoseLandmark.LEFT_SHOULDER, 0.5, 0.6, 0.2)
      setS(s, PoseLandmark.LEFT_EAR, 0.5, 0.5, 0.2)
    })
    const cvaForward = craniovertebralAngle(forward)!
    const cvaUpright = craniovertebralAngle(upright)!
    expect(cvaForward).toBeLessThan(cvaUpright)
  })
})

describe('posture helpers', () => {
  it('shoulderLevelDeg is 0 for level shoulders and >0 when tilted', () => {
    const level = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_SHOULDER, 0.6, 0.4)
      setS(s, PoseLandmark.RIGHT_SHOULDER, 0.4, 0.4)
    })
    expect(shoulderLevelDeg(level)).toBeCloseTo(0, 5)

    const tilted = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_SHOULDER, 0.6, 0.3) // left higher (smaller y)
      setS(s, PoseLandmark.RIGHT_SHOULDER, 0.4, 0.4)
    })
    expect(shoulderLevelDeg(tilted)!).toBeGreaterThan(0)
  })

  it('lateralNeckTiltDeg 0 when ears level', () => {
    const pose = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_EAR, 0.55, 0.3)
      setS(s, PoseLandmark.RIGHT_EAR, 0.45, 0.3)
    })
    expect(lateralNeckTiltDeg(pose)).toBeCloseTo(0, 5)
  })

  it('pelvicTiltDeg ~45 for a 45° hip line', () => {
    const pose = makePose((_w, s) => {
      setS(s, PoseLandmark.LEFT_HIP, 0.6, 0.4)
      setS(s, PoseLandmark.RIGHT_HIP, 0.5, 0.5) // dx=0.1, dy=0.1 → 45°
    })
    expect(pelvicTiltDeg(pose)).toBeCloseTo(45, 3)
  })
})
