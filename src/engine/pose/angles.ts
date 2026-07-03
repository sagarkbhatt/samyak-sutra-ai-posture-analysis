/* ============================================================
   Joint & posture angle helpers (pure, world-space).
   Reuses src/shared/geometry.ts primitives; no DOM/electron here.

   All angles are in degrees. Functions return `null` when the
   required landmarks are missing or below the visibility threshold
   so callers can grey out unreliable readings (§8.6).
   ============================================================ */
import type { JointSpec, PoseResult, Vec3, WorldLandmark } from '../../shared/types'
import { PoseLandmark } from '../../shared/types'
import { THRESHOLDS } from '../../shared/config/config'
import { angleAtVertex, RAD2DEG, toVec } from '../../shared/geometry'

const MIN_VIS = THRESHOLDS.minVisibility

/** True when every requested landmark exists and clears the visibility gate. */
function visible(world: WorldLandmark[], indices: number[], min = MIN_VIS): boolean {
  return indices.every((i) => world[i] != null && world[i].visibility >= min)
}

/** Convenience: world landmark → Vec3. */
const wv = (world: WorldLandmark[], i: PoseLandmark): Vec3 => toVec(world[i])

/**
 * Unsigned joint angle (deg) at `spec.vertex` between rays to `spec.a`/`spec.b`,
 * computed on 3D world landmarks (§8.5 — world landmarks for angle math).
 * Returns null if any of the three landmarks is missing/occluded.
 */
export function jointAngle(pose: PoseResult, spec: JointSpec): number | null {
  const w = pose.world
  if (!pose.present || !visible(w, [spec.vertex, spec.a, spec.b])) return null
  return angleAtVertex(wv(w, spec.a), wv(w, spec.vertex), wv(w, spec.b))
}

/**
 * Craniovertebral angle (CVA) for forward-head posture (§8.7, side view).
 * Angle between the shoulder-horizontal and the shoulder→ear line.
 *
 * Measured in the side (sagittal) 2D projection using the screen X (horizontal)
 * and inverted screen Y (vertical up) — the CVA is defined on the sagittal
 * silhouette, so a 2D horizontal/vertical reference is the clinical convention.
 * A smaller CVA = more forward head. Uses the shoulder/ear pair with the
 * highest combined visibility (whichever side faces the camera).
 */
export function craniovertebralAngle(pose: PoseResult): number | null {
  if (!pose.present) return null
  const s = pose.screen
  if (s.length < 33) return null

  type Pair = { shoulder: number; ear: number; vis: number }
  const candidates: Pair[] = [
    {
      shoulder: PoseLandmark.LEFT_SHOULDER,
      ear: PoseLandmark.LEFT_EAR,
      vis: (s[PoseLandmark.LEFT_SHOULDER]?.visibility ?? 0) + (s[PoseLandmark.LEFT_EAR]?.visibility ?? 0)
    },
    {
      shoulder: PoseLandmark.RIGHT_SHOULDER,
      ear: PoseLandmark.RIGHT_EAR,
      vis: (s[PoseLandmark.RIGHT_SHOULDER]?.visibility ?? 0) + (s[PoseLandmark.RIGHT_EAR]?.visibility ?? 0)
    }
  ]
  const best = candidates.sort((a, b) => b.vis - a.vis)[0]
  if (!visible(pose.world, [best.shoulder, best.ear])) return null

  const sh = s[best.shoulder]
  const ear = s[best.ear]
  // Vector shoulder → ear in image space; screen Y grows downward, so flip it
  // to make "up" positive. CVA = angle of this vector above the horizontal.
  const dx = ear.x - sh.x
  const dy = -(ear.y - sh.y)
  const horizontal = Math.abs(dx)
  const vertical = dy
  // Angle between the shoulder→ear line and the horizontal reference.
  const cva = Math.atan2(vertical, horizontal) * RAD2DEG
  return cva
}

/**
 * Shoulder level: absolute tilt (deg) of the left↔right shoulder line from the
 * horizontal, front view (§8.7). 0 = perfectly level. Uses screen coords.
 */
export function shoulderLevelDeg(pose: PoseResult): number | null {
  if (!pose.present) return null
  const s = pose.screen
  const L = PoseLandmark.LEFT_SHOULDER
  const R = PoseLandmark.RIGHT_SHOULDER
  if (!visible(pose.world, [L, R])) return null
  const dx = s[L].x - s[R].x
  const dy = -(s[L].y - s[R].y)
  return Math.abs(Math.atan2(dy, dx) * RAD2DEG)
}

/**
 * Lateral neck tilt: tilt (deg) of the ear↔ear line from horizontal, front
 * view (§8.7). 0 = head level. Uses screen coords.
 */
export function lateralNeckTiltDeg(pose: PoseResult): number | null {
  if (!pose.present) return null
  const s = pose.screen
  const L = PoseLandmark.LEFT_EAR
  const R = PoseLandmark.RIGHT_EAR
  if (!visible(pose.world, [L, R])) return null
  const dx = s[L].x - s[R].x
  const dy = -(s[L].y - s[R].y)
  return Math.abs(Math.atan2(dy, dx) * RAD2DEG)
}

/**
 * Pelvic tilt (rough, low confidence — §8.7): orientation (deg) of the hip line
 * from horizontal. Uses screen coords. Front view → coronal drop; side view
 * → anterior/posterior tilt proxy. Returns absolute deviation from horizontal.
 */
export function pelvicTiltDeg(pose: PoseResult): number | null {
  if (!pose.present) return null
  const s = pose.screen
  const L = PoseLandmark.LEFT_HIP
  const R = PoseLandmark.RIGHT_HIP
  if (!visible(pose.world, [L, R])) return null
  const dx = s[L].x - s[R].x
  const dy = -(s[L].y - s[R].y)
  return Math.abs(Math.atan2(dy, dx) * RAD2DEG)
}
