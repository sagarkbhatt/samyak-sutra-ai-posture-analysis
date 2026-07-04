/* ============================================================
   Camera geometry from the neutral capture (WS2 — Part B.3).

   Modest, honest goals — a single uncalibrated webcam does not let us
   recover a full extrinsic pose, but two useful scalars are observable:

   • tiltDeg — the signed angle between the patient's trunk-up axis and
     the image vertical, measured on SCREEN landmarks (mid-hip →
     mid-shoulder, y flipped so up is positive). Positive = the patient's
     up axis leans toward image-right. APPROXIMATION: a monocular view
     cannot separate camera roll/tilt from genuine patient lean; during a
     *neutral* capture we attribute the whole deviation to the camera
     (the patient was instructed to stand straight). `buildBodyFrame` on
     the world landmarks is used as the validity gate — no trustworthy
     trunk, no estimate.

   • heightRatio — where the optical centre sits relative to the body
     (0 = floor/feet, 1 = head). The landmark row that projects onto the
     image centre (screen y = 0.5) is at camera height, so we invert a
     piecewise-linear map of known body-height fractions (ankle 0.04,
     hip 0.53, shoulder 0.82, ear 0.93 of stature — standard adult
     anthropometry) against their screen y positions. APPROXIMATIONS:
     assumes a roughly upright patient and near-linear projection between
     adjacent landmarks (fine at typical webcam distances); when the image
     centre falls outside the visible landmark span we extrapolate from
     the nearest segment and clamp to [0, 1].

   Both scalars are medians over the capture frames. Returns null when no
   frame yields a trustworthy trunk.
   ============================================================ */
import type { CameraGeometry, Landmark2D, PoseResult } from '@shared/types'
import { PoseLandmark } from '@shared/types'
import { THRESHOLDS } from '@shared/config/config'
import { RAD2DEG } from '@shared/geometry'
import { buildBodyFrame } from '@engine/pose/bodyFrame'
import { clamp01, mean, median } from './stats'

/** Body-height fractions of stature (standard adult anthropometry). */
const ANKLE_HEIGHT_FRAC = 0.04
const HIP_HEIGHT_FRAC = 0.53
const SHOULDER_HEIGHT_FRAC = 0.82
const EAR_HEIGHT_FRAC = 0.93

/** A known (bodyHeightFraction, screenY) correspondence for one frame. */
interface HeightAnchor {
  frac: number
  y: number
}

const MIN_VIS = THRESHOLDS.minVisibility

/** Midpoint of two screen landmarks; null unless both clear the vis gate. */
function midScreen(s: Landmark2D[], a: PoseLandmark, b: PoseLandmark): { x: number; y: number } | null {
  const la = s[a]
  const lb = s[b]
  if (la == null || lb == null || la.visibility < MIN_VIS || lb.visibility < MIN_VIS) return null
  return { x: (la.x + lb.x) / 2, y: (la.y + lb.y) / 2 }
}

/** Mean screen y of whichever of the given landmarks are visible; null if none. */
function meanVisibleY(s: Landmark2D[], indices: PoseLandmark[]): number | null {
  const ys = indices
    .map((i) => s[i])
    .filter((l): l is Landmark2D => l != null && l.visibility >= MIN_VIS)
    .map((l) => l.y)
  return ys.length > 0 ? mean(ys) : null
}

/**
 * Invert the piecewise-linear (heightFraction → screenY) map at the image
 * centre (y = 0.5). Anchors are sorted by ascending fraction; screen y
 * normally decreases as the fraction rises. Out-of-span centres are
 * extrapolated from the nearest segment; result clamped to [0, 1].
 */
function heightRatioAt(anchors: HeightAnchor[], centerY: number): number | null {
  if (anchors.length < 2) return null
  const lerp = (a: HeightAnchor, b: HeightAnchor): number | null => {
    if (a.y === b.y) return null
    return a.frac + ((a.y - centerY) * (b.frac - a.frac)) / (a.y - b.y)
  }
  // Bracketing segment first.
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i]
    const b = anchors[i + 1]
    if (centerY <= Math.max(a.y, b.y) && centerY >= Math.min(a.y, b.y)) {
      const v = lerp(a, b)
      if (v != null) return clamp01(v)
    }
  }
  // Below the lowest anchor (larger y) → extend the bottom segment;
  // above the highest → extend the top segment.
  const pair =
    centerY > anchors[0].y
      ? ([anchors[0], anchors[1]] as const)
      : ([anchors[anchors.length - 2], anchors[anchors.length - 1]] as const)
  const v = lerp(pair[0], pair[1])
  return v != null ? clamp01(v) : null
}

/**
 * Estimate camera tilt + optical-centre height ratio from the neutral
 * capture frames. Medians across frames; null when nothing is usable.
 */
export function estimateCameraGeometry(frames: PoseResult[]): CameraGeometry | null {
  const tilts: number[] = []
  const heightRatios: number[] = []
  const trunkVis: number[] = []
  let sawAnkle = false
  let sawEar = false

  for (const pose of frames) {
    if (!pose.present || pose.screen.length < 33) continue
    // World-space trunk must be trustworthy before we read its projection.
    if (buildBodyFrame(pose) == null) continue

    const s = pose.screen
    const hipMid = midScreen(s, PoseLandmark.LEFT_HIP, PoseLandmark.RIGHT_HIP)
    const shoulderMid = midScreen(s, PoseLandmark.LEFT_SHOULDER, PoseLandmark.RIGHT_SHOULDER)
    if (hipMid == null || shoulderMid == null) continue

    // Screen-space up vector (image y grows downward → flip).
    const vx = shoulderMid.x - hipMid.x
    const vyUp = hipMid.y - shoulderMid.y
    if (Math.hypot(vx, vyUp) < 1e-6) continue
    tilts.push(Math.atan2(vx, vyUp) * RAD2DEG)

    const anchors: HeightAnchor[] = [
      { frac: HIP_HEIGHT_FRAC, y: hipMid.y },
      { frac: SHOULDER_HEIGHT_FRAC, y: shoulderMid.y }
    ]
    const ankleY = meanVisibleY(s, [PoseLandmark.LEFT_ANKLE, PoseLandmark.RIGHT_ANKLE])
    if (ankleY != null) {
      anchors.push({ frac: ANKLE_HEIGHT_FRAC, y: ankleY })
      sawAnkle = true
    }
    const earY = meanVisibleY(s, [PoseLandmark.LEFT_EAR, PoseLandmark.RIGHT_EAR])
    if (earY != null) {
      anchors.push({ frac: EAR_HEIGHT_FRAC, y: earY })
      sawEar = true
    }
    anchors.sort((a, b) => a.frac - b.frac)

    const ratio = heightRatioAt(anchors, 0.5)
    if (ratio != null) heightRatios.push(ratio)

    trunkVis.push(
      mean(
        [
          PoseLandmark.LEFT_HIP,
          PoseLandmark.RIGHT_HIP,
          PoseLandmark.LEFT_SHOULDER,
          PoseLandmark.RIGHT_SHOULDER
        ].map((i) => s[i].visibility)
      )
    )
  }

  if (tilts.length === 0 || heightRatios.length === 0) return null

  // Confidence: trunk visibility, boosted when the height interpolation had
  // real anchors beyond the trunk (ankles/ears) instead of extrapolating.
  const confidence = clamp01(
    mean(trunkVis) * (0.5 + (sawAnkle ? 0.25 : 0) + (sawEar ? 0.25 : 0))
  )

  return {
    tiltDeg: median(tilts),
    heightRatio: median(heightRatios),
    confidence
  }
}
