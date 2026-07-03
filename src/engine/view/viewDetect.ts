/* ============================================================
   View detection (§8.6, §5 honest confidence) — Agent 3.

   Estimates the patient's facing angle from two independent cues and
   fuses them:

     1. GEOMETRY — the horizontal (mediolateral) projection of the
        shoulder line and hip line. Face-on, the shoulders span a wide
        horizontal band; as the patient turns side-on the projection
        collapses toward zero and the depth (z) separation grows. We
        read facing as atan2(depthSpan, widthSpan) so 0° = front-on and
        90° = full side. Hip line gives a second, corroborating read.

     2. VISIBILITY ASYMMETRY — MediaPipe drops confidence on the far
        side of a side-on subject (the occluded arm/leg). A large
        left↔right visibility gap therefore also implies a side view.

   Both cues are mapped to 0..90° and blended. Confidence reflects how
   well the cues agree and how visible the trunk landmarks are — low
   when landmarks are missing so downstream gating stays honest.
   ============================================================ */
import type { EstimateView } from '../../shared/pipeline'
import { PoseLandmark } from '../../shared/types'
import type { Thresholds, ViewEstimate, WorldLandmark, Vec3 } from '../../shared/types'
import { sub, length, toVec } from '../../shared/geometry'

const { LEFT_SHOULDER, RIGHT_SHOULDER, LEFT_HIP, RIGHT_HIP } = PoseLandmark

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n))
const RAD2DEG = 180 / Math.PI

/**
 * Facing angle (deg) implied by one horizontal body line (shoulders or
 * hips). `widthSpan` = |Δx| (mediolateral projection in the image
 * plane), `depthSpan` = |Δz| (how far the line has rotated into depth).
 * atan2 gives 0° when the line lies flat across the frame (front-on)
 * and 90° when it points straight into the camera (side-on).
 */
function lineFacingDeg(a: Vec3, b: Vec3): number {
  const widthSpan = Math.abs(a[0] - b[0])
  const depthSpan = Math.abs(a[2] - b[2])
  if (widthSpan < 1e-6 && depthSpan < 1e-6) return 0
  return Math.atan2(depthSpan, widthSpan) * RAD2DEG
}

/** Mean visibility of a landmark set (0 when any are missing). */
function meanVis(lms: (WorldLandmark | undefined)[]): number {
  let sum = 0
  for (const l of lms) {
    if (l == null) return 0
    sum += l.visibility
  }
  return sum / lms.length
}

export const estimateView: EstimateView = (pose, thresholds: Thresholds): ViewEstimate => {
  const w = pose.world
  const ls = w?.[LEFT_SHOULDER]
  const rs = w?.[RIGHT_SHOULDER]
  const lh = w?.[LEFT_HIP]
  const rh = w?.[RIGHT_HIP]

  // Nothing usable → we genuinely don't know; call it angled at zero confidence.
  if (!pose.present || !ls || !rs || !lh || !rh) {
    return { view: 'angled', facingDeg: 45, confidence: 0 }
  }

  const tol = thresholds.viewToleranceDeg
  const minVis = thresholds.minVisibility

  // --- Cue 1: geometry of shoulder + hip lines ---
  const shoulderFacing = lineFacingDeg(toVec(ls), toVec(rs))
  const hipFacing = lineFacingDeg(toVec(lh), toVec(rh))
  // Shoulders are the more reliable trunk line; weight them slightly higher.
  const geomFacing = 0.6 * shoulderFacing + 0.4 * hipFacing

  // --- Cue 2: left/right visibility asymmetry ---
  const leftVis = meanVis([ls, lh])
  const rightVis = meanVis([rs, rh])
  const denom = leftVis + rightVis
  // 0 = symmetric (front), →1 = one side occluded (side). Map to 0..90.
  const asym = denom > 1e-6 ? Math.abs(leftVis - rightVis) / denom : 0
  const visFacing = clamp01(asym) * 90

  // --- Fuse: geometry leads, visibility corroborates ---
  const facingDeg = Math.max(0, Math.min(90, 0.7 * geomFacing + 0.3 * visFacing))

  // --- Bucket with viewToleranceDeg ---
  let view: ViewEstimate['view']
  if (facingDeg <= tol) view = 'front'
  else if (facingDeg >= 90 - tol) view = 'side'
  else view = 'angled'

  // --- Confidence ---
  // (a) trunk landmarks well seen?
  const overallVis = (leftVis + rightVis) / 2
  const visConf = clamp01((overallVis - minVis) / (1 - minVis))
  // (b) do the two cues agree? (disagreement → hedge)
  const agreement = 1 - clamp01(Math.abs(geomFacing - visFacing) / 90)
  // (c) how far inside its bucket are we? Readings near a boundary are
  //     ambiguous, so confidence tapers as facingDeg approaches ±tol.
  const distToBoundary =
    view === 'angled'
      ? Math.min(facingDeg - tol, 90 - tol - facingDeg)
      : Math.min(Math.abs(facingDeg - tol), Math.abs(facingDeg - (90 - tol)))
  const marginConf = clamp01(distToBoundary / tol)

  // Trunk width sanity: a degenerate (near-zero) shoulder span means the
  // pose is unreliable regardless of what the numbers say.
  const shoulderLen = length(sub(toVec(ls), toVec(rs)))
  const spanConf = clamp01(shoulderLen / 0.2)

  const confidence = clamp01(
    visConf * (0.5 + 0.5 * agreement) * (0.4 + 0.6 * marginConf) * (0.5 + 0.5 * spanConf)
  )

  return { view, facingDeg, confidence }
}
