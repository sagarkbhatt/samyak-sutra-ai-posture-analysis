/* Live overlay + capture loop — public surface (Agent 5/WS5, §8.8).
   Consumed by the renderer shell (Agent 4) as `@renderer/overlay`. */
export { OverlayCanvas } from './OverlayCanvas'
export { LiveReadouts } from './readouts'
export { startCaptureLoop, lastCaptureOf } from './captureLoop'
export type { FrameAnalysisV2 } from './captureLoop'
