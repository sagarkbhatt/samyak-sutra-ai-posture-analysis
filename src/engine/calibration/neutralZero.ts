/* ============================================================
   Neutral-zero calibration (WS2 — Part B.1). The biggest accuracy win:
   capture the patient's TRUE anatomical zero (standing relaxed, arms at
   side, facing forward) so ROM is measured relative to *this patient's*
   neutral rather than geometric zero.

   From ~N still frames we compute, per movement in the catalogue, the
   median `primaryAngle` over every frame × every available side (median
   pools both sides — at anatomical neutral the body is nominally
   symmetric, and pooling doubles the sample). Movements whose landmarks
   are not visible during the capture are simply skipped; applyCalibration
   falls back to no correction for them.

   Posture metrics get their own baseline (postureBaseline) — they are
   *compared* against neutral downstream rather than offset-subtracted.

   Capture confidence = mean landmark visibility × inter-frame stillness,
   so a capture that was occluded OR taken while the patient was moving
   scores low and the UI can ask for a retake.
   ============================================================ */
import type { MovementDef, NeutralCapture, PoseResult, Side } from '@shared/types'
import { MOVEMENTS } from '@shared/config/config'
import { buildBodyFrame } from '@engine/pose/bodyFrame'
import { primaryAngle } from '@engine/pose/planeDecomp'
import {
  craniovertebralAngle,
  lateralNeckTiltDeg,
  pelvicTiltDeg,
  shoulderLevelDeg
} from '@engine/pose/angles'
import { clamp01, mean, median } from './stats'

/** Minimum usable frames for a neutral capture (need pairs for stillness). */
const MIN_NEUTRAL_FRAMES = 3

/**
 * Mean per-landmark world displacement (metres/frame) at which the capture
 * counts as fully "not still". Genuine standing stillness jitters ~a few mm;
 * 5 cm mean motion per frame means the patient was clearly moving.
 */
const STILLNESS_TOL_M = 0.05

/** Posture-baseline metrics captured at neutral (keys are the baseline ids). */
const POSTURE_METRICS: Record<string, (pose: PoseResult) => number | null> = {
  cva: craniovertebralAngle,
  shoulderLevel: shoulderLevelDeg,
  lateralNeckTilt: lateralNeckTiltDeg,
  pelvicTilt: pelvicTiltDeg
}

/** True when the frame carries a full landmark set we can measure on. */
function usableFrame(pose: PoseResult): boolean {
  return pose.present && pose.world.length >= 33 && pose.screen.length >= 33
}

/** The sides `primaryAngle` should be sampled with for a movement. */
function sidesFor(movement: MovementDef): (Side | 'center')[] {
  const lateral = movement.sides.filter((s): s is 'left' | 'right' => s === 'left' || s === 'right')
  return lateral.length > 0 ? lateral : ['center']
}

/** Mean world-landmark visibility over the given frames (capture quality). */
function meanVisibility(frames: PoseResult[]): number {
  return mean(frames.map((f) => mean(f.world.map((l) => l.visibility))))
}

/**
 * Stillness 0..1 from mean per-landmark displacement between consecutive
 * frames: 1 = perfectly still, 0 = mean motion ≥ STILLNESS_TOL_M per frame.
 */
function stillness(frames: PoseResult[]): number {
  const displacements: number[] = []
  for (let i = 1; i < frames.length; i++) {
    const prev = frames[i - 1].world
    const curr = frames[i].world
    const perLandmark: number[] = []
    for (let j = 0; j < Math.min(prev.length, curr.length); j++) {
      const dx = curr[j].x - prev[j].x
      const dy = curr[j].y - prev[j].y
      const dz = curr[j].z - prev[j].z
      perLandmark.push(Math.sqrt(dx * dx + dy * dy + dz * dz))
    }
    if (perLandmark.length > 0) displacements.push(mean(perLandmark))
  }
  if (displacements.length === 0) return 1
  return clamp01(1 - mean(displacements) / STILLNESS_TOL_M)
}

/**
 * Capture the patient's anatomical neutral from ~N still frames.
 *
 * Per movement in MOVEMENTS: median `primaryAngle` across every usable frame
 * and every available side. Movements with too few visible samples (< half
 * the usable frames) are skipped rather than stored with a junk offset.
 *
 * Returns null when the stream is unusable: fewer than MIN_NEUTRAL_FRAMES
 * usable frames, or not a single movement could be measured.
 */
export function captureNeutral(frames: PoseResult[]): NeutralCapture | null {
  const usable = frames.filter(usableFrame)
  if (usable.length < MIN_NEUTRAL_FRAMES) return null

  // Body frames are reused across the whole movement catalogue per frame.
  const analysed = usable.map((pose) => ({ pose, frame: buildBodyFrame(pose) }))
  const minSamples = Math.ceil(usable.length / 2)

  const anglesById: Record<string, number> = {}
  for (const movement of MOVEMENTS) {
    const samples: number[] = []
    for (const { pose, frame } of analysed) {
      for (const side of sidesFor(movement)) {
        const angle = primaryAngle(pose, frame, movement, side)
        if (angle != null && Number.isFinite(angle)) samples.push(angle)
      }
    }
    if (samples.length >= minSamples) anglesById[movement.id] = median(samples)
  }
  if (Object.keys(anglesById).length === 0) return null

  const postureBaseline: Record<string, number> = {}
  for (const [key, metric] of Object.entries(POSTURE_METRICS)) {
    const samples: number[] = []
    for (const { pose } of analysed) {
      const value = metric(pose)
      if (value != null && Number.isFinite(value)) samples.push(value)
    }
    if (samples.length >= minSamples) postureBaseline[key] = median(samples)
  }

  return {
    anglesById,
    postureBaseline,
    capturedAt: Date.now(),
    confidence: clamp01(meanVisibility(usable) * stillness(usable))
  }
}
