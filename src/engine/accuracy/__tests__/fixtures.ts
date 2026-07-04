/* Synthetic pose streams for accuracy-layer tests (style mirrors
   src/engine/pose/__tests__/fixtures.ts). World landmarks are metric
   (metres), origin ~mid-hip; screen landmarks are normalised [0,1]. */
import type { Landmark2D, MovementDef, PoseResult, WorldLandmark } from '@shared/types'
import { PoseLandmark } from '@shared/types'

/** A fully-visible landmark array of length 33, all at origin. */
export function blankWorld(): WorldLandmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 1 }))
}
export function blankScreen(): Landmark2D[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }))
}

export function makePose(
  set: (world: WorldLandmark[], screen: Landmark2D[]) => void,
  timestampMs = 0,
  present = true
): PoseResult {
  const world = blankWorld()
  const screen = blankScreen()
  set(world, screen)
  return { world, screen, timestampMs, present }
}

/** Set a world landmark position (visibility defaults to 1). */
export function setW(
  world: WorldLandmark[],
  i: PoseLandmark,
  x: number,
  y: number,
  z: number,
  visibility = 1
): void {
  world[i] = { x, y, z, visibility }
}

/* ---------- standard body with constant limb lengths ---------- */

/** Known-good limb geometry: arms 0.3 m per segment, legs 0.4 m. */
export const BODY: ReadonlyArray<readonly [PoseLandmark, number, number, number]> = [
  [PoseLandmark.LEFT_SHOULDER, 0.2, 0.5, 0],
  [PoseLandmark.RIGHT_SHOULDER, -0.2, 0.5, 0],
  [PoseLandmark.LEFT_ELBOW, 0.2, 0.2, 0],
  [PoseLandmark.RIGHT_ELBOW, -0.2, 0.2, 0],
  [PoseLandmark.LEFT_WRIST, 0.2, -0.1, 0],
  [PoseLandmark.RIGHT_WRIST, -0.2, -0.1, 0],
  [PoseLandmark.LEFT_HIP, 0.1, 0, 0],
  [PoseLandmark.RIGHT_HIP, -0.1, 0, 0],
  [PoseLandmark.LEFT_KNEE, 0.1, -0.4, 0],
  [PoseLandmark.RIGHT_KNEE, -0.1, -0.4, 0],
  [PoseLandmark.LEFT_ANKLE, 0.1, -0.8, 0],
  [PoseLandmark.RIGHT_ANKLE, -0.1, -0.8, 0]
]

/** A pose with the standard body applied; tweak via `mutate` afterwards. */
export function makeBodyPose(
  timestampMs: number,
  mutate?: (world: WorldLandmark[], screen: Landmark2D[]) => void
): PoseResult {
  return makePose((world, screen) => {
    for (const [i, x, y, z] of BODY) setW(world, i, x, y, z)
    mutate?.(world, screen)
  }, timestampMs)
}

/* ---------- movement definition under test ---------- */

/** Minimal left-elbow-flexion MovementDef (vertex at the elbow). */
export const ELBOW_FLEXION_LEFT: MovementDef = {
  id: 'elbow_flexion',
  region: 'elbow',
  label: 'Elbow flexion / extension',
  plane: 'sagittal',
  requiredView: 'side',
  sides: ['left', 'right'],
  instruction: 'Bend the elbow as far as comfortable.',
  targetRom: [0, 150],
  reliability: 'high',
  kind: 'rom',
  joints: {
    left: {
      vertex: PoseLandmark.LEFT_ELBOW,
      a: PoseLandmark.LEFT_SHOULDER,
      b: PoseLandmark.LEFT_WRIST
    },
    right: {
      vertex: PoseLandmark.RIGHT_ELBOW,
      a: PoseLandmark.RIGHT_SHOULDER,
      b: PoseLandmark.RIGHT_WRIST
    }
  }
}

/* ---------- deterministic noise ---------- */

/** Mulberry32 — tiny seeded PRNG so noise tests are reproducible. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export { PoseLandmark }
