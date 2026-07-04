/* Synthetic calibration fixtures — a full 33-landmark standing skeleton with
   known metric geometry (same style as src/engine/pose/__tests__/fixtures.ts).

   World: metres, origin ~mid-hip, +y up, +x = patient's left, patient facing
   the camera. Key widths are built EXACTLY at the anthropometric population
   means used by autoScale so the ground-truth scale is 1:
     biacromial 0.365 m · hip width 0.19 m · ear-to-ear 0.145 m

   Screen: simple orthographic projection of the base (unscaled) body —
     sx = 0.5 + 0.8·x (patient's left appears at larger image x, as MediaPipe
                       reports for a camera-facing subject)
     sy = 0.5 − 0.45·y (image y grows downward; mid-hip sits at y = 0.5)
   `worldScale` rescales the WORLD landmarks only (as if MediaPipe's metric
   estimate were off), leaving the screen projection unchanged. */
import type { Landmark2D, PoseResult, WorldLandmark } from '@shared/types'
import { PoseLandmark } from '@shared/types'

const DEG2RAD = Math.PI / 180

export interface StandingPoseOptions {
  /** Multiply all world coordinates (screen untouched). Default 1. */
  worldScale?: number
  /** Interior elbow angle (deg), both arms; upper arms vertical. Default 165. */
  elbowAngleDeg?: number
  timestampMs?: number
  /** Final hook to perturb landmarks (runs after everything else). */
  mutate?: (world: WorldLandmark[], screen: Landmark2D[]) => void
}

type XYZ = [number, number, number]

/** Base standing body, metres, mid-hip origin, +y up, +x = patient's left. */
function baseBody(elbowAngleDeg: number): XYZ[] {
  const body: XYZ[] = Array.from({ length: 33 }, () => [0, 0, 0])
  const set = (i: PoseLandmark, x: number, y: number, z: number): void => {
    body[i] = [x, y, z]
  }
  const mirror = (left: PoseLandmark, right: PoseLandmark, x: number, y: number, z: number): void => {
    set(left, x, y, z)
    set(right, -x, y, z)
  }

  set(PoseLandmark.NOSE, 0, 0.63, -0.08)
  mirror(PoseLandmark.LEFT_EYE_INNER, PoseLandmark.RIGHT_EYE_INNER, 0.015, 0.66, -0.06)
  mirror(PoseLandmark.LEFT_EYE, PoseLandmark.RIGHT_EYE, 0.03, 0.66, -0.06)
  mirror(PoseLandmark.LEFT_EYE_OUTER, PoseLandmark.RIGHT_EYE_OUTER, 0.045, 0.66, -0.055)
  mirror(PoseLandmark.LEFT_EAR, PoseLandmark.RIGHT_EAR, 0.0725, 0.64, 0) // 0.145 m apart
  mirror(PoseLandmark.MOUTH_LEFT, PoseLandmark.MOUTH_RIGHT, 0.02, 0.6, -0.07)
  mirror(PoseLandmark.LEFT_SHOULDER, PoseLandmark.RIGHT_SHOULDER, 0.1825, 0.46, 0) // 0.365 m
  mirror(PoseLandmark.LEFT_ELBOW, PoseLandmark.RIGHT_ELBOW, 0.1825, 0.16, 0) // upper arm vertical
  mirror(PoseLandmark.LEFT_HIP, PoseLandmark.RIGHT_HIP, 0.095, 0, 0) // 0.19 m
  mirror(PoseLandmark.LEFT_KNEE, PoseLandmark.RIGHT_KNEE, 0.095, -0.45, 0)
  mirror(PoseLandmark.LEFT_ANKLE, PoseLandmark.RIGHT_ANKLE, 0.095, -0.85, 0)
  mirror(PoseLandmark.LEFT_HEEL, PoseLandmark.RIGHT_HEEL, 0.095, -0.9, 0.03)
  mirror(PoseLandmark.LEFT_FOOT_INDEX, PoseLandmark.RIGHT_FOOT_INDEX, 0.095, -0.89, -0.12)

  // Forearm: interior angle at the elbow between elbow→shoulder (straight up)
  // and elbow→wrist. dir = (sin φ outward, −cos φ) with φ = 180° − angle gives
  // an exact interior angle of `elbowAngleDeg`.
  const phi = (180 - elbowAngleDeg) * DEG2RAD
  const forearm = 0.26
  for (const sideSign of [1, -1] as const) {
    const elbow: XYZ = [0.1825 * sideSign, 0.16, 0]
    const dir: XYZ = [Math.sin(phi) * sideSign, -Math.cos(phi), 0]
    const wrist: XYZ = [elbow[0] + forearm * dir[0], elbow[1] + forearm * dir[1], 0]
    const hand = (along: number, dx: number, dz: number): XYZ => [
      wrist[0] + along * dir[0] + dx * sideSign,
      wrist[1] + along * dir[1],
      dz
    ]
    if (sideSign === 1) {
      set(PoseLandmark.LEFT_WRIST, ...wrist)
      set(PoseLandmark.LEFT_PINKY, ...hand(0.08, 0.01, 0))
      set(PoseLandmark.LEFT_INDEX, ...hand(0.08, 0.005, -0.02))
      set(PoseLandmark.LEFT_THUMB, ...hand(0.05, -0.01, -0.02))
    } else {
      set(PoseLandmark.RIGHT_WRIST, ...wrist)
      set(PoseLandmark.RIGHT_PINKY, ...hand(0.08, 0.01, 0))
      set(PoseLandmark.RIGHT_INDEX, ...hand(0.08, 0.005, -0.02))
      set(PoseLandmark.RIGHT_THUMB, ...hand(0.05, -0.01, -0.02))
    }
  }
  return body
}

/** A fully-visible standing pose with known geometry. */
export function standingPose(opts: StandingPoseOptions = {}): PoseResult {
  const { worldScale = 1, elbowAngleDeg = 165, timestampMs = 0, mutate } = opts
  const body = baseBody(elbowAngleDeg)

  const world: WorldLandmark[] = body.map(([x, y, z]) => ({
    x: x * worldScale,
    y: y * worldScale,
    z: z * worldScale,
    visibility: 1
  }))
  const screen: Landmark2D[] = body.map(([x, y]) => ({
    x: 0.5 + 0.8 * x,
    y: 0.5 - 0.45 * y,
    z: 0,
    visibility: 1
  }))
  mutate?.(world, screen)
  return { world, screen, timestampMs, present: true }
}

/** Drop the given landmarks below the visibility gate (world + screen). */
export function hide(pose: PoseResult, indices: PoseLandmark[], visibility = 0): void {
  for (const i of indices) {
    pose.world[i].visibility = visibility
    pose.screen[i].visibility = visibility
  }
}

export { PoseLandmark }
