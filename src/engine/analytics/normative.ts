/* ============================================================
   ROM vs normative (Part D-analytics).
   Compares an observation's excursion against the most-specific
   age/sex normative band (normative.json via findNormative),
   falling back to the movement's targetRom when no band matches.
   ============================================================ */
import { findNormative } from '@shared/config/config'
import type { MovementDef, Observation, Sex } from '@shared/types'

/** % of normative ROM achieved + degrees of deficit. */
export interface NormativeResult {
  pct: number | null
  deficitDeg: number | null
}

const EMPTY: NormativeResult = { pct: null, deficitDeg: null }

/**
 * pct        = excursion / normative span × 100 (may exceed 100 for
 *              hypermobile patients — deliberately not clamped).
 * deficitDeg = degrees short of the normative span (never negative).
 *
 * Static posture readings are absolute values, not excursions, so 'posture'
 * movements return nulls — their comparison happens against thresholds, not
 * normative ROM spans.
 */
export function computeNormative(
  obs: Observation,
  movement: MovementDef,
  age: number | null,
  sex: Sex | null
): NormativeResult {
  if (movement.kind === 'posture') return EMPTY

  const entry = findNormative(movement.id, age, sex)
  const rom = entry?.rom ?? movement.targetRom
  const span = rom[1] - rom[0]
  if (!(span > 0) || !Number.isFinite(obs.excursion) || obs.excursion < 0) return EMPTY

  return {
    pct: (obs.excursion / span) * 100,
    deficitDeg: Math.max(0, span - obs.excursion)
  }
}
