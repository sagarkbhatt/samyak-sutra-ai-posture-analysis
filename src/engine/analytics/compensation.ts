/* ============================================================
   Compensation detection (Part D-analytics).
   Implements every metric named in compensations.json and evaluates the
   applicable rules for one frame. The capture flow flags a rule when
   |value| exceeds rule.thresholdDeg at any point during the capture.

   Conventions: screen landmarks are normalised [0,1] with y growing
   DOWNWARD (so "up" = −Δy); world landmarks + the body frame provide the
   transverse/frontal-plane math. All values are signed degrees — rules
   fire on magnitude, the sign tells the clinician the direction.
   ============================================================ */
import { THRESHOLDS } from '@shared/config/config'
import { dot, midpoint, RAD2DEG, scale, signedAngleAround, sub, toVec, angleBetween } from '@shared/geometry'
import type { BodyFrame, CompensationRule, PoseResult, Side, Vec3, WorldLandmark } from '@shared/types'
import { PoseLandmark } from '@shared/types'

const MIN_VIS = THRESHOLDS.minVisibility

const wv = (world: WorldLandmark[], i: PoseLandmark): Vec3 => toVec(world[i])

function visW(pose: PoseResult, indices: number[]): boolean {
  const w = pose.world
  return pose.present && indices.every((i) => w[i] != null && w[i].visibility >= MIN_VIS)
}

function visS(pose: PoseResult, indices: number[]): boolean {
  const s = pose.screen
  return pose.present && indices.every((i) => s[i] != null && s[i].visibility >= MIN_VIS)
}

/* ---------- Screen-line helpers ---------- */

/**
 * Signed tilt (deg) of the left↔right landmark line from the image
 * horizontal: POSITIVE = left landmark higher than right.
 */
function lineTiltDeg(pose: PoseResult, left: PoseLandmark, right: PoseLandmark): number | null {
  if (!visS(pose, [left, right])) return null
  const s = pose.screen
  const dx = Math.abs(s[left].x - s[right].x)
  if (dx < 1e-9) return null
  const leftUp = -(s[left].y - s[right].y)
  return Math.atan2(leftUp, dx) * RAD2DEG
}

/**
 * Signed tilt with the moving side's elevation positive: 'left' keeps the
 * left-higher-positive convention, 'right' flips it, 'center' reports the
 * magnitude (no moving side to attribute the sign to).
 */
function sidedTilt(tilt: number | null, side: Side | 'center'): number | null {
  if (tilt == null) return null
  if (side === 'left') return tilt
  if (side === 'right') return -tilt
  return Math.abs(tilt)
}

/* ---------- Metric implementations ---------- */

/**
 * trunk_lean_deg: lean of the trunk midline (mid-hip→mid-shoulder, screen)
 * away from the image vertical. Signed: positive = leaning toward the
 * image's +x. Rules fire on magnitude.
 */
function trunkLeanDeg(pose: PoseResult): number | null {
  const required = [
    PoseLandmark.LEFT_SHOULDER,
    PoseLandmark.RIGHT_SHOULDER,
    PoseLandmark.LEFT_HIP,
    PoseLandmark.RIGHT_HIP
  ]
  if (!visS(pose, required)) return null
  const s = pose.screen
  const shoulderMid = {
    x: (s[PoseLandmark.LEFT_SHOULDER].x + s[PoseLandmark.RIGHT_SHOULDER].x) / 2,
    y: (s[PoseLandmark.LEFT_SHOULDER].y + s[PoseLandmark.RIGHT_SHOULDER].y) / 2
  }
  const hipMid = {
    x: (s[PoseLandmark.LEFT_HIP].x + s[PoseLandmark.RIGHT_HIP].x) / 2,
    y: (s[PoseLandmark.LEFT_HIP].y + s[PoseLandmark.RIGHT_HIP].y) / 2
  }
  const dx = shoulderMid.x - hipMid.x
  const dyUp = -(shoulderMid.y - hipMid.y)
  if (dyUp <= 1e-9) return null
  return Math.atan2(dx, dyUp) * RAD2DEG
}

/**
 * trunk_rotation_deg: transverse-plane twist of the shoulder line vs the
 * hip line about the patient's up axis (world space; needs the body frame).
 */
function trunkRotationDeg(pose: PoseResult, frame: BodyFrame | null): number | null {
  if (frame == null) return null
  const required = [
    PoseLandmark.LEFT_SHOULDER,
    PoseLandmark.RIGHT_SHOULDER,
    PoseLandmark.LEFT_HIP,
    PoseLandmark.RIGHT_HIP
  ]
  if (!visW(pose, required)) return null
  const w = pose.world
  const shoulderLine = sub(wv(w, PoseLandmark.LEFT_SHOULDER), wv(w, PoseLandmark.RIGHT_SHOULDER))
  const hipLine = sub(wv(w, PoseLandmark.LEFT_HIP), wv(w, PoseLandmark.RIGHT_HIP))
  return signedAngleAround(shoulderLine, hipLine, frame.up)
}

/**
 * pelvic_hike_deg: hip-line tilt, positive = the MOVING side's hip is
 * elevated (classic hip-hike substitution during hip flexion/abduction).
 *
 * pelvic_drop_deg: same geometry read from the stance leg — positive = the
 * hip OPPOSITE `side` sits lower (positive Trendelenburg). Numerically both
 * equal the stance/moving-side-up tilt; they are separate metrics so rules
 * document the intended clinical reading.
 */
function pelvicTiltSided(pose: PoseResult, side: Side | 'center'): number | null {
  return sidedTilt(lineTiltDeg(pose, PoseLandmark.LEFT_HIP, PoseLandmark.RIGHT_HIP), side)
}

/** shoulder_hike_deg: shoulder-line tilt, positive = moving-side shoulder elevated. */
function shoulderHikeDeg(pose: PoseResult, side: Side | 'center'): number | null {
  return sidedTilt(lineTiltDeg(pose, PoseLandmark.LEFT_SHOULDER, PoseLandmark.RIGHT_SHOULDER), side)
}

/** Project a vector onto the patient's frontal plane (drop the AP component). */
function toFrontalPlane(v: Vec3, frame: BodyFrame): Vec3 {
  return sub(v, scale(frame.ap, dot(v, frame.ap)))
}

/** knee_valgus_deg for ONE leg: frontal-plane thigh-on-shank deviation, + = medial collapse. */
function kneeValgusForLeg(
  pose: PoseResult,
  frame: BodyFrame,
  hip: PoseLandmark,
  knee: PoseLandmark,
  ankle: PoseLandmark,
  medial: Vec3
): number | null {
  if (!visW(pose, [hip, knee, ankle])) return null
  const w = pose.world
  const thigh = toFrontalPlane(sub(wv(w, knee), wv(w, hip)), frame)
  const shank = toFrontalPlane(sub(wv(w, ankle), wv(w, knee)), frame)
  const tLen = Math.hypot(thigh[0], thigh[1], thigh[2])
  const sLen = Math.hypot(shank[0], shank[1], shank[2])
  if (tLen < 1e-6 || sLen < 1e-6) return null
  const deviation = angleBetween(thigh, shank)
  // Medial (valgus) when the knee bows toward the midline of the hip–ankle chord.
  const chordMid = midpoint(wv(w, hip), wv(w, ankle))
  const bow = toFrontalPlane(sub(wv(w, knee), chordMid), frame)
  const sign = dot(bow, medial) >= 0 ? 1 : -1
  return sign * deviation
}

/**
 * knee_valgus_deg: frontal-plane angle between thigh and shank, signed so
 * POSITIVE = knee collapsed medially (valgus), negative = varus. For
 * 'center' (bilateral squat) the worse (largest-magnitude) leg is reported.
 */
function kneeValgusDeg(pose: PoseResult, frame: BodyFrame | null, side: Side | 'center'): number | null {
  if (frame == null) return null
  const ml = frame.mediolateral // right-hip → left-hip
  const leftLeg = (): number | null =>
    kneeValgusForLeg(pose, frame, PoseLandmark.LEFT_HIP, PoseLandmark.LEFT_KNEE, PoseLandmark.LEFT_ANKLE, scale(ml, -1))
  const rightLeg = (): number | null =>
    kneeValgusForLeg(pose, frame, PoseLandmark.RIGHT_HIP, PoseLandmark.RIGHT_KNEE, PoseLandmark.RIGHT_ANKLE, ml)
  if (side === 'left') return leftLeg()
  if (side === 'right') return rightLeg()
  const l = leftLeg()
  const r = rightLeg()
  if (l == null) return r
  if (r == null) return l
  return Math.abs(l) >= Math.abs(r) ? l : r
}

/* ---------- Rule evaluation ---------- */

/**
 * Evaluate each rule's metric for this frame (deg), keyed by rule id.
 * Rules whose landmarks are occluded this frame are simply omitted.
 * The capture flow flags a rule when |value| exceeds rule.thresholdDeg.
 */
export function evaluateCompensations(
  pose: PoseResult,
  bodyFrame: BodyFrame | null,
  rules: CompensationRule[],
  side: Side | 'center'
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const rule of rules) {
    let value: number | null = null
    switch (rule.metric) {
      case 'trunk_lean_deg':
        value = trunkLeanDeg(pose)
        break
      case 'trunk_rotation_deg':
        value = trunkRotationDeg(pose, bodyFrame)
        break
      case 'pelvic_hike_deg':
      case 'pelvic_drop_deg':
        value = pelvicTiltSided(pose, side)
        break
      case 'shoulder_hike_deg':
        value = shoulderHikeDeg(pose, side)
        break
      case 'knee_valgus_deg':
        value = kneeValgusDeg(pose, bodyFrame, side)
        break
    }
    if (value != null && Number.isFinite(value)) out[rule.id] = value
  }
  return out
}
