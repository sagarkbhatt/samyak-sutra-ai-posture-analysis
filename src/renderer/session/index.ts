/* Session state + summary + export + V2 workflow components
   (§8.1, §8.9, §11, Plan Part C) — Agents 5/6.
   Public surface for wiring by the composition layer. */
export { SessionProvider, useSession, sessionReducer, initialStoreState } from './sessionStore'
export type { SessionStoreState, SessionAction } from './sessionStore'
export { SummaryScreen } from './SummaryScreen'
export { CaptureControl } from './CaptureControl'
export { ObservationList } from './ObservationList'
export { ProtocolRunner } from './ProtocolRunner'
export {
  buildSummaryDoc,
  formatSummaryText,
  summaryToJSON,
  copyToClipboard,
  downloadJSON
} from './exporters'
