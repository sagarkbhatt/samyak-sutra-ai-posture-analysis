/* ============================================================
   Multi-view reference (WS2 — Part B.4). Stores the front + side
   reference poses captured during calibration and auto-detects which
   side of the patient faces the camera in side views.

   Dominant-side detection: in a true side view MediaPipe reports much
   higher visibility for the near-side landmarks than for the occluded
   far side. We compare the mean visibility of the left-body landmark
   set vs the right-body set in the SIDE reference pose; 'left' means
   the patient's left side faces the camera. When the asymmetry is
   below a small margin (front-ish pose, or no side capture at all) we
   return null rather than guessing.
   ============================================================ */
import type { MultiViewReference, PoseResult } from '@shared/types'
import { PoseLandmark } from '@shared/types'
import { mean } from './stats'

/** Paired lateral landmarks used for the visibility-asymmetry vote. */
const LEFT_SET: PoseLandmark[] = [
  PoseLandmark.LEFT_EAR,
  PoseLandmark.LEFT_SHOULDER,
  PoseLandmark.LEFT_ELBOW,
  PoseLandmark.LEFT_WRIST,
  PoseLandmark.LEFT_HIP,
  PoseLandmark.LEFT_KNEE,
  PoseLandmark.LEFT_ANKLE
]
const RIGHT_SET: PoseLandmark[] = [
  PoseLandmark.RIGHT_EAR,
  PoseLandmark.RIGHT_SHOULDER,
  PoseLandmark.RIGHT_ELBOW,
  PoseLandmark.RIGHT_WRIST,
  PoseLandmark.RIGHT_HIP,
  PoseLandmark.RIGHT_KNEE,
  PoseLandmark.RIGHT_ANKLE
]

/**
 * Minimum mean-visibility gap between the two sides before we commit to a
 * dominant side. Below this the pose is effectively symmetric (front view)
 * and the answer would be noise.
 */
const MIN_VIS_MARGIN = 0.05

/** Which side of the patient faces the camera in the side pose, if clear. */
function dominantSideOf(side: PoseResult | null): 'left' | 'right' | null {
  if (side == null || !side.present || side.world.length < 33) return null
  const leftVis = mean(LEFT_SET.map((i) => side.world[i]?.visibility ?? 0))
  const rightVis = mean(RIGHT_SET.map((i) => side.world[i]?.visibility ?? 0))
  const diff = leftVis - rightVis
  if (Math.abs(diff) < MIN_VIS_MARGIN) return null
  return diff > 0 ? 'left' : 'right'
}

/**
 * Build the multi-view reference from the calibration wizard's front and
 * side captures (either may be null when skipped).
 */
export function buildMultiViewReference(
  front: PoseResult | null,
  side: PoseResult | null
): MultiViewReference {
  return { front, side, dominantSide: dominantSideOf(side) }
}
