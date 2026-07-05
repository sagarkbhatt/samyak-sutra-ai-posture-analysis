/* ============================================================
   Derived analytics (WS3) — public API.
     normative.ts     — ROM vs age/sex normative (% + deficit)
     asymmetry.ts     — bilateral asymmetry index (L vs R %)
     compensation.ts  — per-frame compensation metrics + flags
     quality.ts       — smoothness (jerk) + rep-to-rep consistency
   The exported names and signatures are FROZEN (Phase 0 contract).
   ============================================================ */
export { computeNormative } from './normative'
export type { NormativeResult } from './normative'
export { computeAsymmetry } from './asymmetry'
export { evaluateCompensations } from './compensation'
export { computeQuality } from './quality'
export type { QualityResult, QualitySample } from './quality'
