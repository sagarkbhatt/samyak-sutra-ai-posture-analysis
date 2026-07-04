/* ============================================================
   Calibration subsystem (WS2 — Part B) — public API.
     neutralZero.ts  — anatomical neutral capture (median per movement)
     autoScale.ts    — anthropometric metric scale (no user input)
     cameraGeom.ts   — camera tilt / optical-centre height from neutral
     multiView.ts    — front+side reference + dominant-side detection
     applyCal.ts     — per-frame neutral-zero application (pure, fast)
   The exported names/signatures below are FROZEN (Phase 0 contract).
   ============================================================ */
export { emptyCalibration, applyCalibration } from './applyCal'
export { captureNeutral } from './neutralZero'
export { estimateScale } from './autoScale'
export { estimateCameraGeometry } from './cameraGeom'
export { buildMultiViewReference } from './multiView'
