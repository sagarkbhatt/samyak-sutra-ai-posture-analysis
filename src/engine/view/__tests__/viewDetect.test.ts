/* View detection tests (§8.6) — synthetic BlazePose skeletons.
   Relative imports so the suite runs without a root vitest alias config. */
import { describe, it, expect } from 'vitest'
import { estimateView } from '../viewDetect'
import { PoseLandmark } from '../../../shared/types'
import type { PoseResult, WorldLandmark, Thresholds } from '../../../shared/types'

const THRESHOLDS: Thresholds = {
  cvaForwardHeadDeg: 50,
  shoulderLevelDeg: 2,
  lateralNeckTiltDeg: 3,
  pelvicTiltDeg: 4,
  minVisibility: 0.5,
  viewToleranceDeg: 25
}

const lm = (x: number, y: number, z: number, visibility = 1): WorldLandmark => ({
  x,
  y,
  z,
  visibility
})

/** Build a length-33 world array, filling only the landmarks we set. */
function poseFrom(set: Partial<Record<PoseLandmark, WorldLandmark>>): PoseResult {
  const world: WorldLandmark[] = Array.from({ length: 33 }, () => lm(0, 0, 0, 0))
  for (const k of Object.keys(set)) {
    const i = Number(k) as PoseLandmark
    world[i] = set[i]!
  }
  return { world, screen: [], timestampMs: 0, present: true }
}

/** Front-facing: shoulders/hips span wide in x, flat in z, both sides visible. */
function frontPose(): PoseResult {
  return poseFrom({
    [PoseLandmark.LEFT_SHOULDER]: lm(-0.2, 0.5, 0.0, 0.95),
    [PoseLandmark.RIGHT_SHOULDER]: lm(0.2, 0.5, 0.0, 0.95),
    [PoseLandmark.LEFT_HIP]: lm(-0.15, 0.0, 0.0, 0.95),
    [PoseLandmark.RIGHT_HIP]: lm(0.15, 0.0, 0.0, 0.95)
  })
}

/** Side-on: shoulder/hip x-span collapses, z-separation grows, far side occluded. */
function sidePose(): PoseResult {
  return poseFrom({
    // near shoulder well seen, far shoulder pushed into depth + low visibility
    [PoseLandmark.LEFT_SHOULDER]: lm(0.02, 0.5, -0.18, 0.95),
    [PoseLandmark.RIGHT_SHOULDER]: lm(0.0, 0.5, 0.18, 0.25),
    [PoseLandmark.LEFT_HIP]: lm(0.02, 0.0, -0.14, 0.95),
    [PoseLandmark.RIGHT_HIP]: lm(0.0, 0.0, 0.14, 0.25)
  })
}

/** ~45° oblique: moderate x-span and moderate z-separation. */
function angledPose(): PoseResult {
  return poseFrom({
    [PoseLandmark.LEFT_SHOULDER]: lm(-0.13, 0.5, -0.13, 0.9),
    [PoseLandmark.RIGHT_SHOULDER]: lm(0.13, 0.5, 0.13, 0.75),
    [PoseLandmark.LEFT_HIP]: lm(-0.1, 0.0, -0.1, 0.9),
    [PoseLandmark.RIGHT_HIP]: lm(0.1, 0.0, 0.1, 0.75)
  })
}

describe('estimateView', () => {
  it('classifies a clearly front-facing skeleton as front', () => {
    const est = estimateView(frontPose(), THRESHOLDS)
    expect(est.view).toBe('front')
    expect(est.facingDeg).toBeLessThanOrEqual(THRESHOLDS.viewToleranceDeg)
    expect(est.confidence).toBeGreaterThan(0.5)
  })

  it('classifies a side pose as side (collapsed shoulder span + visibility drop)', () => {
    const est = estimateView(sidePose(), THRESHOLDS)
    expect(est.view).toBe('side')
    expect(est.facingDeg).toBeGreaterThanOrEqual(90 - THRESHOLDS.viewToleranceDeg)
  })

  it('classifies an oblique pose as angled', () => {
    const est = estimateView(angledPose(), THRESHOLDS)
    expect(est.view).toBe('angled')
    expect(est.facingDeg).toBeGreaterThan(THRESHOLDS.viewToleranceDeg)
    expect(est.facingDeg).toBeLessThan(90 - THRESHOLDS.viewToleranceDeg)
  })

  it('facingDeg stays within 0..90', () => {
    for (const p of [frontPose(), sidePose(), angledPose()]) {
      const est = estimateView(p, THRESHOLDS)
      expect(est.facingDeg).toBeGreaterThanOrEqual(0)
      expect(est.facingDeg).toBeLessThanOrEqual(90)
    }
  })

  it('returns zero confidence when the pose is absent', () => {
    const est = estimateView(
      { world: [], screen: [], timestampMs: 0, present: false },
      THRESHOLDS
    )
    expect(est.confidence).toBe(0)
  })

  it('returns zero confidence when trunk landmarks are missing', () => {
    const est = estimateView(poseFrom({}), THRESHOLDS)
    // all-zero, zero-visibility landmarks → untrustworthy
    expect(est.confidence).toBe(0)
  })
})
