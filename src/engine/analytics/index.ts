/* ============================================================
   Derived analytics (WS3) — PHASE 0 STUBS.
   WS3 replaces these with real implementations:
     normative.ts     — ROM vs age/sex normative (% + deficit)
     asymmetry.ts     — bilateral asymmetry index (L vs R %)
     compensation.ts  — per-frame compensation metrics + flags
     quality.ts       — smoothness (jerk) + rep-to-rep consistency
   The exported signatures below are FROZEN.
   ============================================================ */
import type { FrameQuality } from '@shared/pipeline'
import type {
  BodyFrame,
  CompensationRule,
  MovementDef,
  Observation,
  PoseResult,
  Sex,
  Side
} from '@shared/types'

/** % of normative ROM achieved + degrees of deficit. */
export interface NormativeResult {
  pct: number | null
  deficitDeg: number | null
}

/** STUB. WS3 → look up findNormative() and compare excursion. */
export function computeNormative(
  _obs: Observation,
  _movement: MovementDef,
  _age: number | null,
  _sex: Sex | null
): NormativeResult {
  return { pct: null, deficitDeg: null }
}

/**
 * STUB. WS3 → asymmetry index: |L−R| / max(L,R) × 100 over paired
 * observations of the same movement.
 */
export function computeAsymmetry(left: Observation | null, right: Observation | null): number | null {
  void left
  void right
  return null
}

/**
 * STUB. WS3 → evaluate each rule's metric for this frame (deg).
 * Called per processed frame during a capture; the capture flow flags a rule
 * when |value| exceeds rule.thresholdDeg.
 */
export function evaluateCompensations(
  _pose: PoseResult,
  _bodyFrame: BodyFrame | null,
  _rules: CompensationRule[],
  _side: Side | 'center'
): Record<string, number> {
  return {}
}

/** Movement-quality summary computed over a capture's angle samples. */
export interface QualityResult {
  /** 0..1 — inverse normalised jerk. */
  smoothness: number | null
  /** 0..1 — rep-to-rep consistency. */
  consistency: number | null
}

/** STUB. WS3 → smoothness/jerk + consistency over the angle stream. */
export function computeQuality(
  _samples: { angleDeg: number; timestampMs: number; quality: FrameQuality }[]
): QualityResult {
  return { smoothness: null, consistency: null }
}
