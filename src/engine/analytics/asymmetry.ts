/* ============================================================
   Bilateral asymmetry index (Part D-analytics).
   Paired left/right observations of the same movement → % difference.
   ============================================================ */
import type { Observation } from '@shared/types'

/**
 * Asymmetry index = |L − R| / max(L, R) × 100, computed on excursion.
 * 0 = perfectly symmetric; 100 = one side moved, the other did not.
 * Returns null when either side is missing or neither side produced a
 * meaningful excursion (avoids dividing by ~0 on empty captures).
 */
export function computeAsymmetry(left: Observation | null, right: Observation | null): number | null {
  if (left == null || right == null) return null
  const l = left.excursion
  const r = right.excursion
  if (!Number.isFinite(l) || !Number.isFinite(r)) return null
  const max = Math.max(l, r)
  if (max <= 1e-6) return null
  return (Math.abs(l - r) / max) * 100
}
