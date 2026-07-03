/* ============================================================
   Shared pure geometry primitives (world space, metres).
   Used by the pose/math engine and view detection. No side effects.
   ============================================================ */
import type { Vec3, WorldLandmark } from './types'

export const toVec = (l: { x: number; y: number; z: number }): Vec3 => [l.x, l.y, l.z]

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]

export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]

export const length = (a: Vec3): number => Math.sqrt(dot(a, a))

export const normalize = (a: Vec3): Vec3 => {
  const len = length(a)
  return len < 1e-9 ? [0, 0, 0] : [a[0] / len, a[1] / len, a[2] / len]
}

export const midpoint = (a: Vec3, b: Vec3): Vec3 => scale(add(a, b), 0.5)

export const RAD2DEG = 180 / Math.PI
export const DEG2RAD = Math.PI / 180

/** Unsigned angle (deg) at vertex `v` between points `a` and `b`. */
export function angleAtVertex(a: Vec3, v: Vec3, b: Vec3): number {
  const va = normalize(sub(a, v))
  const vb = normalize(sub(b, v))
  const c = Math.max(-1, Math.min(1, dot(va, vb)))
  return Math.acos(c) * RAD2DEG
}

/** Unsigned angle (deg) between two direction vectors. */
export function angleBetween(a: Vec3, b: Vec3): number {
  const c = Math.max(-1, Math.min(1, dot(normalize(a), normalize(b))))
  return Math.acos(c) * RAD2DEG
}

/** Signed angle (deg) of `v` around `axis`, measured from reference `ref`. */
export function signedAngleAround(v: Vec3, ref: Vec3, axis: Vec3): number {
  const n = normalize(axis)
  const vp = normalize(sub(v, scale(n, dot(v, n))))
  const rp = normalize(sub(ref, scale(n, dot(ref, n))))
  const c = Math.max(-1, Math.min(1, dot(vp, rp)))
  const s = dot(cross(rp, vp), n)
  return Math.atan2(s, c) * RAD2DEG
}

/** True if all supplied landmarks meet the visibility threshold. */
export function allVisible(landmarks: WorldLandmark[], indices: number[], min: number): boolean {
  return indices.every((i) => landmarks[i] != null && landmarks[i].visibility >= min)
}
