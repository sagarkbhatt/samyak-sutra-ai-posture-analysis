/* Session state + summary + export (§8.1, §8.9, §11) — Agent 6.
   Public surface for wiring by the composition layer. */
export { SessionProvider, useSession } from './sessionStore'
export { SummaryScreen } from './SummaryScreen'
export {
  buildSummaryDoc,
  formatSummaryText,
  summaryToJSON,
  copyToClipboard,
  downloadJSON
} from './exporters'
