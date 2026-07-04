import { describe, it, expect } from 'vitest'
import { standingPose, hide, PoseLandmark } from './fixtures'
import { estimateCameraGeometry } from '../cameraGeom'

const DEG2RAD = Math.PI / 180

describe('estimateCameraGeometry', () => {
  it('reads ~0° tilt and hip-height optical centre from a straight-on capture', () => {
    // Fixture projection puts mid-hip exactly at screen y = 0.5 (image centre)
    // and the trunk perfectly vertical.
    const frames = [0, 1, 2].map((i) => standingPose({ timestampMs: i * 33 }))
    const geom = estimateCameraGeometry(frames)
    expect(geom).not.toBeNull()
    expect(geom!.tiltDeg).toBeCloseTo(0, 1)
    // Image centre at the hips → hip height fraction of stature (0.53).
    expect(geom!.heightRatio).toBeCloseTo(0.53, 2)
    expect(geom!.confidence).toBeGreaterThan(0.9)
  })

  it('recovers a known 10° trunk-vs-image-vertical tilt', () => {
    const t = 10 * DEG2RAD
    const hipMid = { x: 0.5, y: 0.7 }
    const shoulderMid = { x: 0.5 + 0.3 * Math.sin(t), y: 0.7 - 0.3 * Math.cos(t) }
    const frames = [0, 1, 2].map((i) =>
      standingPose({
        timestampMs: i * 33,
        mutate: (_world, screen) => {
          screen[PoseLandmark.LEFT_HIP] = { x: hipMid.x + 0.05, y: hipMid.y, z: 0, visibility: 1 }
          screen[PoseLandmark.RIGHT_HIP] = { x: hipMid.x - 0.05, y: hipMid.y, z: 0, visibility: 1 }
          screen[PoseLandmark.LEFT_SHOULDER] = {
            x: shoulderMid.x + 0.05,
            y: shoulderMid.y,
            z: 0,
            visibility: 1
          }
          screen[PoseLandmark.RIGHT_SHOULDER] = {
            x: shoulderMid.x - 0.05,
            y: shoulderMid.y,
            z: 0,
            visibility: 1
          }
          // Restrict height anchors to the trunk (test the extrapolation path).
          for (const i of [
            PoseLandmark.LEFT_EAR,
            PoseLandmark.RIGHT_EAR,
            PoseLandmark.LEFT_ANKLE,
            PoseLandmark.RIGHT_ANKLE
          ]) {
            screen[i].visibility = 0
          }
        }
      })
    )
    const geom = estimateCameraGeometry(frames)!
    expect(geom.tiltDeg).toBeCloseTo(10, 1)
    // Image centre y=0.5 between hip (0.7 → 0.53) and shoulder (0.4046 → 0.82):
    // 0.53 + 0.2·0.29/0.2954 ≈ 0.726.
    expect(geom.heightRatio).toBeCloseTo(0.726, 2)
    // Trunk-only anchors → lower confidence than a full-body capture.
    expect(geom.confidence).toBeLessThan(0.9)
  })

  it('returns null when no frame is usable', () => {
    expect(estimateCameraGeometry([])).toBeNull()
    const absent = { ...standingPose(), present: false }
    expect(estimateCameraGeometry([absent])).toBeNull()

    const noTrunk = standingPose()
    hide(noTrunk, [
      PoseLandmark.LEFT_HIP,
      PoseLandmark.RIGHT_HIP,
      PoseLandmark.LEFT_SHOULDER,
      PoseLandmark.RIGHT_SHOULDER
    ])
    expect(estimateCameraGeometry([noTrunk])).toBeNull()
  })
})
