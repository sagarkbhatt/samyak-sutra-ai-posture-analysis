/* ============================================================
   Calibration application (WS2 — Part B.5). Pure and fast: this runs
   once per processed frame inside the measurement loop.

   Correction applied: rawAngle − neutral.anglesById[movement.id] for
   'rom' movements when a neutral offset was captured for that movement.
   Posture ('posture') and functional movements are returned untouched —
   posture metrics are compared against neutral.postureBaseline by the
   analytics layer instead of being offset-subtracted here.

   Identity when calibration is null, not yet marked calibrated, has no
   neutral capture, or has no offset for this movement.
   ============================================================ */
import type { ApplyCalibration } from '@shared/pipeline'
import type { CalibrationState } from '@shared/types'

/** Fresh empty (uncalibrated) state. */
export function emptyCalibration(): CalibrationState {
  return {
    neutral: null,
    scale: null,
    camera: null,
    reference: null,
    calibrated: false,
    createdAt: Date.now()
  }
}

/** Neutral-zero offset for 'rom' movements; identity otherwise. Pure. */
export const applyCalibration: ApplyCalibration = (rawAngleDeg, movement, calibration) => {
  if (calibration == null || !calibration.calibrated || calibration.neutral == null) {
    return rawAngleDeg
  }
  if (movement.kind !== 'rom') return rawAngleDeg
  const offset = calibration.neutral.anglesById[movement.id]
  if (typeof offset !== 'number' || !Number.isFinite(offset)) return rawAngleDeg
  return rawAngleDeg - offset
}
