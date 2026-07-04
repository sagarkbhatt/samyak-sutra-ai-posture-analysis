/* ============================================================
   Automatic metric scale (WS2 — Part B.2). No patient-height input.

   MediaPipe world landmarks are *approximately* metric already; this
   module estimates a residual correction factor from stable,
   camera-pose-insensitive anthropometric widths measured on the world
   landmarks and compared to adult population means:

     biacromial (shoulder) width  ≈ 0.365 m
     inter-hip landmark spacing   ≈ 0.190 m  (≈ hip-joint-centre distance)
     bitragion (ear-to-ear) width ≈ 0.145 m

   Per reference: median world-space distance over the capture frames →
   per-reference scale = populationMeanM / medianDistance. The combined
   scale is the MEDIAN of the per-reference scales (robust to one bad
   reference), and confidence is driven by how well the references agree.

   Honest limits: population means ignore individual build (broad/narrow
   shoulders bias the scale by ±10% or so), which is fine for the
   distance/posture metrics scale feeds — joint ANGLES are scale-invariant
   and never touched by this. When no reference is measurable we fall
   back to { 1, null, 0, 'default' }.
   ============================================================ */
import type { PoseResult, ScaleEstimate, WorldLandmark } from '@shared/types'
import { PoseLandmark } from '@shared/types'
import { THRESHOLDS } from '@shared/config/config'
import { clamp01, median } from './stats'

/** One anthropometric width reference: a landmark pair + its population mean. */
interface ReferenceSpec {
  id: 'biacromial' | 'hipWidth' | 'headWidth'
  a: PoseLandmark
  b: PoseLandmark
  /** Adult population mean of this width, metres. */
  meanM: number
}

/** Adult population mean widths (metres) — see banner for provenance/limits. */
export const BIACROMIAL_MEAN_M = 0.365
export const HIP_WIDTH_MEAN_M = 0.19
export const HEAD_WIDTH_MEAN_M = 0.145

const REFERENCES: ReferenceSpec[] = [
  {
    id: 'biacromial',
    a: PoseLandmark.LEFT_SHOULDER,
    b: PoseLandmark.RIGHT_SHOULDER,
    meanM: BIACROMIAL_MEAN_M
  },
  { id: 'hipWidth', a: PoseLandmark.LEFT_HIP, b: PoseLandmark.RIGHT_HIP, meanM: HIP_WIDTH_MEAN_M },
  { id: 'headWidth', a: PoseLandmark.LEFT_EAR, b: PoseLandmark.RIGHT_EAR, meanM: HEAD_WIDTH_MEAN_M }
]

/** Segments shorter than this (world units) are degenerate → rejected. */
const MIN_SEGMENT_WU = 0.02

/**
 * Relative disagreement between per-reference scales at which confidence
 * reaches zero (30% spread = the references flatly contradict each other).
 */
const AGREEMENT_SPAN = 0.3

const DEFAULT_SCALE: ScaleEstimate = {
  metersPerWorldUnit: 1,
  biacromialM: null,
  confidence: 0,
  method: 'default'
}

function landmarkDistance(world: WorldLandmark[], a: PoseLandmark, b: PoseLandmark): number | null {
  const la = world[a]
  const lb = world[b]
  if (la == null || lb == null) return null
  if (la.visibility < THRESHOLDS.minVisibility || lb.visibility < THRESHOLDS.minVisibility) {
    return null
  }
  const dx = la.x - lb.x
  const dy = la.y - lb.y
  const dz = la.z - lb.z
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
  return d >= MIN_SEGMENT_WU ? d : null
}

/**
 * Estimate the metres-per-world-unit scale from anthropometric widths.
 * Robust combination: median of per-reference scales; confidence scales
 * with (a) how many of the three references were measurable and (b) how
 * well their independent scale estimates agree.
 */
export function estimateScale(frames: PoseResult[]): ScaleEstimate {
  const usable = frames.filter((f) => f.present && f.world.length >= 33)
  if (usable.length === 0) return { ...DEFAULT_SCALE }

  const scales: number[] = []
  let biacromialWorldUnits: number | null = null

  for (const ref of REFERENCES) {
    const distances: number[] = []
    for (const frame of usable) {
      const d = landmarkDistance(frame.world, ref.a, ref.b)
      if (d != null) distances.push(d)
    }
    if (distances.length === 0) continue
    const medianDist = median(distances)
    scales.push(ref.meanM / medianDist)
    if (ref.id === 'biacromial') biacromialWorldUnits = medianDist
  }
  if (scales.length === 0) return { ...DEFAULT_SCALE }

  const metersPerWorldUnit = median(scales)
  // Agreement: worst relative deviation of any reference from the median.
  const spread = Math.max(...scales.map((s) => Math.abs(s - metersPerWorldUnit))) / metersPerWorldUnit
  const agreement = clamp01(1 - spread / AGREEMENT_SPAN)
  const confidence = clamp01(agreement * (scales.length / REFERENCES.length))

  return {
    metersPerWorldUnit,
    biacromialM: biacromialWorldUnits != null ? biacromialWorldUnits * metersPerWorldUnit : null,
    confidence,
    method: 'anthropometric'
  }
}
