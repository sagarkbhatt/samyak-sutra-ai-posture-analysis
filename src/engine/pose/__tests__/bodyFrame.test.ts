import { describe, it, expect } from 'vitest'
import { makePose, setW, PoseLandmark } from './fixtures'
import { buildBodyFrame } from '../bodyFrame'
import { dot } from '../../../shared/geometry'

/** Standing patient facing -Z (toward camera): up=+Y, right-hip→left-hip=+X. */
function standingPose() {
  return makePose((w) => {
    setW(w, PoseLandmark.LEFT_HIP, 0.1, 0, 0)
    setW(w, PoseLandmark.RIGHT_HIP, -0.1, 0, 0)
    setW(w, PoseLandmark.LEFT_SHOULDER, 0.1, 0.5, 0)
    setW(w, PoseLandmark.RIGHT_SHOULDER, -0.1, 0.5, 0)
  })
}

describe('buildBodyFrame', () => {
  it('builds an orthonormal patient basis', () => {
    const frame = buildBodyFrame(standingPose())!
    expect(frame).not.toBeNull()

    // up = mid-hip → mid-shoulder = +Y
    expect(frame.up[0]).toBeCloseTo(0, 6)
    expect(frame.up[1]).toBeCloseTo(1, 6)
    expect(frame.up[2]).toBeCloseTo(0, 6)

    // mediolateral = right-hip → left-hip = +X
    expect(frame.mediolateral[0]).toBeCloseTo(1, 6)

    // origin = mid-hip = (0,0,0)
    expect(frame.origin[0]).toBeCloseTo(0, 6)
    expect(frame.origin[1]).toBeCloseTo(0, 6)

    // Orthonormality
    expect(dot(frame.up, frame.mediolateral)).toBeCloseTo(0, 6)
    expect(dot(frame.up, frame.ap)).toBeCloseTo(0, 6)
    expect(dot(frame.mediolateral, frame.ap)).toBeCloseTo(0, 6)
    expect(dot(frame.up, frame.up)).toBeCloseTo(1, 6)
    expect(dot(frame.ap, frame.ap)).toBeCloseTo(1, 6)
  })

  it('re-orthogonalises when hip and torso lines are not perpendicular', () => {
    const pose = makePose((w) => {
      setW(w, PoseLandmark.LEFT_HIP, 0.1, 0.02, 0) // slight tilt on hip line
      setW(w, PoseLandmark.RIGHT_HIP, -0.1, -0.02, 0)
      setW(w, PoseLandmark.LEFT_SHOULDER, 0.1, 0.5, 0)
      setW(w, PoseLandmark.RIGHT_SHOULDER, -0.1, 0.5, 0)
    })
    const frame = buildBodyFrame(pose)!
    expect(dot(frame.up, frame.mediolateral)).toBeCloseTo(0, 6)
    expect(dot(frame.up, frame.ap)).toBeCloseTo(0, 6)
    expect(dot(frame.mediolateral, frame.ap)).toBeCloseTo(0, 6)
  })

  it('returns null when hips are not visible', () => {
    const pose = makePose((w) => {
      setW(w, PoseLandmark.LEFT_HIP, 0.1, 0, 0, 0.1)
      setW(w, PoseLandmark.RIGHT_HIP, -0.1, 0, 0, 0.1)
      setW(w, PoseLandmark.LEFT_SHOULDER, 0.1, 0.5, 0)
      setW(w, PoseLandmark.RIGHT_SHOULDER, -0.1, 0.5, 0)
    })
    expect(buildBodyFrame(pose)).toBeNull()
  })

  it('returns null when pose absent', () => {
    expect(buildBodyFrame(makePose(() => {}, false))).toBeNull()
  })
})
