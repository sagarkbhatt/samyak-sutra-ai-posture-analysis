/* View detection + reliability gating (§8.6) — Agent 3.
   Public surface consumed by the capture loop (Agent 5) & session (Agent 6). */
export { estimateView } from './viewDetect'
export { gateReliability, nudgeFor } from './reliability'
