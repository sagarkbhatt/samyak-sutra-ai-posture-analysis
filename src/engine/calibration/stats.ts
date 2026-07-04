/* ============================================================
   Calibration-internal numeric helpers (WS2).
   Tiny, pure, dependency-free — shared by the calibration modules
   only (the pose engine has its own geometry primitives).
   ============================================================ */

/** Median of a numeric sample. NaN for an empty sample — callers must guard. */
export function median(values: number[]): number {
  if (values.length === 0) return NaN
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** Arithmetic mean. NaN for an empty sample — callers must guard. */
export function mean(values: number[]): number {
  if (values.length === 0) return NaN
  return values.reduce((acc, v) => acc + v, 0) / values.length
}

/** Clamp to the unit interval. */
export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))
