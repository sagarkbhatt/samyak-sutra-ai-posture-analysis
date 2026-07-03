/* Live overlay + capture loop — public surface (Agent 5, §8.8).
   Consumed by the renderer shell (Agent 4) as `@renderer/overlay`. */
export { OverlayCanvas } from './OverlayCanvas'
export { LiveReadouts } from './readouts'
export { startCaptureLoop } from './captureLoop'
