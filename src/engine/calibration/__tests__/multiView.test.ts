import { describe, it, expect } from 'vitest'
import { standingPose, hide, PoseLandmark } from './fixtures'
import { buildMultiViewReference } from '../multiView'

const RIGHT_SIDE_SET = [
  PoseLandmark.RIGHT_EAR,
  PoseLandmark.RIGHT_SHOULDER,
  PoseLandmark.RIGHT_ELBOW,
  PoseLandmark.RIGHT_WRIST,
  PoseLandmark.RIGHT_HIP,
  PoseLandmark.RIGHT_KNEE,
  PoseLandmark.RIGHT_ANKLE
]
const LEFT_SIDE_SET = [
  PoseLandmark.LEFT_EAR,
  PoseLandmark.LEFT_SHOULDER,
  PoseLandmark.LEFT_ELBOW,
  PoseLandmark.LEFT_WRIST,
  PoseLandmark.LEFT_HIP,
  PoseLandmark.LEFT_KNEE,
  PoseLandmark.LEFT_ANKLE
]

describe('buildMultiViewReference', () => {
  it('detects the left side facing the camera (right side occluded)', () => {
    const front = standingPose()
    const side = standingPose()
    hide(side, RIGHT_SIDE_SET, 0.2) // far side barely visible
    const ref = buildMultiViewReference(front, side)
    expect(ref.dominantSide).toBe('left')
    expect(ref.front).toBe(front)
    expect(ref.side).toBe(side)
  })

  it('detects the right side facing the camera', () => {
    const side = standingPose()
    hide(side, LEFT_SIDE_SET, 0.2)
    expect(buildMultiViewReference(null, side).dominantSide).toBe('right')
  })

  it('stays null for a symmetric (front-ish) side capture', () => {
    expect(buildMultiViewReference(standingPose(), standingPose()).dominantSide).toBeNull()
  })

  it('stays null when the side capture is missing or empty', () => {
    const front = standingPose()
    expect(buildMultiViewReference(front, null)).toEqual({
      front,
      side: null,
      dominantSide: null
    })
    const absent = { ...standingPose(), present: false }
    expect(buildMultiViewReference(front, absent).dominantSide).toBeNull()
  })
})
