/* ============================================================
   report/ public API (WS6) — enhanced report view + narrative.
   App integration imports from '@renderer/report'.
   ============================================================ */
export { ReportView } from './ReportView'
export {
  computeAsymmetryPairs,
  generateNarrative,
  normativeDeficit,
  normativePct
} from './narrative'
export type { AsymmetryPair } from './narrative'
