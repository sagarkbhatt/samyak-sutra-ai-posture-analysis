/* ============================================================
   Measure registry + derived skeleton (WS3).

   - Named MeasureFns for V2 movements that aren't a vertex+two-rays triple
     (wrist deviation, rotations, functional tests…). The capture loop
     resolves `MovementDef.measure` here and falls back to `primaryAngle`
     when the movement has no named measure.
   - Named ScanFns for multi-metric static posture scans (sagittal profile,
     frontal posture).
   - deriveSkeleton(): the derived neck / spine-midline / pelvis-center
     points (BlazePose has none), gated on source-landmark visibility.

   Conventions: world landmarks are metric (origin ~mid-hip); screen
   landmarks are normalised [0,1] with y growing DOWNWARD. All returned
   angles are degrees. Every fn is pure per frame and returns null when
   its landmarks are missing/occluded so the UI can grey the reading out.
   The exported names `getMeasure` / `getScan` / `deriveSkeleton` and their
   signatures are FROZEN (pipeline contract).
   ============================================================ */
import type { DeriveSkeleton, DerivedSkeleton, MeasureFn, ScanFn } from '@shared/pipeline'
import type { Landmark2D, PoseResult, Side, Vec3, WorldLandmark } from '@shared/types'
import { PoseLandmark } from '@shared/types'
import { THRESHOLDS } from '@shared/config/config'
import {
  angleAtVertex,
  angleBetween,
  dot,
  midpoint,
  normalize,
  RAD2DEG,
  signedAngleAround,
  sub,
  toVec
} from '@shared/geometry'
import {
  craniovertebralAngle,
  jointAngle,
  lateralNeckTiltDeg,
  pelvicTiltDeg,
  shoulderLevelDeg
} from './angles'

const MIN_VIS = THRESHOLDS.minVisibility

/* ---------- Local helpers ---------- */

/** Per-side landmark indices used by the sided measures. */
interface SideLandmarks {
  shoulder: PoseLandmark
  elbow: PoseLandmark
  wrist: PoseLandmark
  index: PoseLandmark
  pinky: PoseLandmark
  hip: PoseLandmark
  knee: PoseLandmark
  ankle: PoseLandmark
  heel: PoseLandmark
  foot: PoseLandmark
  ear: PoseLandmark
}

const LEFT: SideLandmarks = {
  shoulder: PoseLandmark.LEFT_SHOULDER,
  elbow: PoseLandmark.LEFT_ELBOW,
  wrist: PoseLandmark.LEFT_WRIST,
  index: PoseLandmark.LEFT_INDEX,
  pinky: PoseLandmark.LEFT_PINKY,
  hip: PoseLandmark.LEFT_HIP,
  knee: PoseLandmark.LEFT_KNEE,
  ankle: PoseLandmark.LEFT_ANKLE,
  heel: PoseLandmark.LEFT_HEEL,
  foot: PoseLandmark.LEFT_FOOT_INDEX,
  ear: PoseLandmark.LEFT_EAR
}

const RIGHT: SideLandmarks = {
  shoulder: PoseLandmark.RIGHT_SHOULDER,
  elbow: PoseLandmark.RIGHT_ELBOW,
  wrist: PoseLandmark.RIGHT_WRIST,
  index: PoseLandmark.RIGHT_INDEX,
  pinky: PoseLandmark.RIGHT_PINKY,
  hip: PoseLandmark.RIGHT_HIP,
  knee: PoseLandmark.RIGHT_KNEE,
  ankle: PoseLandmark.RIGHT_ANKLE,
  heel: PoseLandmark.RIGHT_HEEL,
  foot: PoseLandmark.RIGHT_FOOT_INDEX,
  ear: PoseLandmark.RIGHT_EAR
}

const wv = (world: WorldLandmark[], i: PoseLandmark): Vec3 => toVec(world[i])

/** True when every world landmark exists and clears the visibility gate. */
function visW(pose: PoseResult, indices: number[]): boolean {
  const w = pose.world
  return pose.present && indices.every((i) => w[i] != null && w[i].visibility >= MIN_VIS)
}

/** True when every screen landmark exists and clears the visibility gate. */
function visS(pose: PoseResult, indices: number[]): boolean {
  const s = pose.screen
  return pose.present && indices.every((i) => s[i] != null && s[i].visibility >= MIN_VIS)
}

/**
 * Resolve a lateral side for a sided measure. 'center' picks the side whose
 * key landmarks are better seen (whichever faces the camera).
 */
function resolveSide(
  pose: PoseResult,
  side: Side | 'center',
  keyOf: (lm: SideLandmarks) => PoseLandmark[]
): SideLandmarks | null {
  if (side === 'left') return LEFT
  if (side === 'right') return RIGHT
  const visSum = (lm: SideLandmarks): number =>
    keyOf(lm).reduce((acc, i) => acc + (pose.world[i]?.visibility ?? 0), 0)
  const l = visSum(LEFT)
  const r = visSum(RIGHT)
  if (l === 0 && r === 0) return null
  return l >= r ? LEFT : RIGHT
}

/** +1 when the side's lateral (away-from-midline) direction is +mediolateral. */
const lateralSign = (lm: SideLandmarks): number => (lm === LEFT ? 1 : -1)

/* ============================================================
   MeasureFns — single scalar per frame (deg)
   ============================================================ */

/** Craniovertebral angle (forward-head posture, side view). */
const cvaMeasure: MeasureFn = (pose) => craniovertebralAngle(pose)

/**
 * Shoulder horizontal abduction/adduction (transverse plane, coarse depth).
 * Heading of the upper-arm segment in the patient's transverse plane:
 * 0° = arm straight lateral (90° abduction position), positive = horizontal
 * adduction (sweeping anteriorly across the chest), negative = horizontal
 * abduction behind the frontal plane.
 */
const shoulderHorizontal: MeasureFn = (pose, bodyFrame, side) => {
  if (bodyFrame == null) return null
  const lm = resolveSide(pose, side, (s) => [s.shoulder, s.elbow])
  if (lm == null || !visW(pose, [lm.shoulder, lm.elbow])) return null
  const seg = normalize(sub(wv(pose.world, lm.elbow), wv(pose.world, lm.shoulder)))
  const lateral = dot(seg, bodyFrame.mediolateral) * lateralSign(lm)
  const anterior = dot(seg, bodyFrame.ap)
  if (Math.abs(lateral) < 1e-9 && Math.abs(anterior) < 1e-9) return null
  return Math.atan2(anterior, lateral) * RAD2DEG
}

/**
 * Shoulder internal/external rotation with the elbow at 90° (coarse).
 * Heading of the FOREARM in the transverse plane: 0° = forearm pointing
 * straight anterior (neutral rotation), positive = external rotation
 * (forearm swings laterally), negative = internal rotation (across the
 * stomach). Depth-limited → 'coarse' in the catalogue.
 */
const shoulderRotationElbow90: MeasureFn = (pose, bodyFrame, side) => {
  if (bodyFrame == null) return null
  const lm = resolveSide(pose, side, (s) => [s.elbow, s.wrist])
  if (lm == null || !visW(pose, [lm.elbow, lm.wrist])) return null
  const forearm = normalize(sub(wv(pose.world, lm.wrist), wv(pose.world, lm.elbow)))
  const lateral = dot(forearm, bodyFrame.mediolateral) * lateralSign(lm)
  const anterior = dot(forearm, bodyFrame.ap)
  if (Math.abs(lateral) < 1e-9 && Math.abs(anterior) < 1e-9) return null
  return Math.atan2(lateral, anterior) * RAD2DEG
}

/**
 * Wrist angulation: unsigned angle between the forearm axis (elbow→wrist)
 * and the hand axis (wrist→mid(index,pinky)). 0° = hand in line with the
 * forearm. Serves BOTH wrist flexion/extension and radial/ulnar deviation —
 * the plane of movement is set by the scripted instruction; with only the
 * wrist/index/pinky landmarks the two cannot be separated robustly (hence
 * 'coarse' in the catalogue).
 */
const wristAngulation: MeasureFn = (pose, _bodyFrame, side) => {
  const lm = resolveSide(pose, side, (s) => [s.elbow, s.wrist, s.index, s.pinky])
  if (lm == null || !visW(pose, [lm.elbow, lm.wrist, lm.index, lm.pinky])) return null
  const w = pose.world
  const forearm = sub(wv(w, lm.wrist), wv(w, lm.elbow))
  const hand = sub(midpoint(wv(w, lm.index), wv(w, lm.pinky)), wv(w, lm.wrist))
  const fLen = Math.hypot(forearm[0], forearm[1], forearm[2])
  const hLen = Math.hypot(hand[0], hand[1], hand[2])
  if (fLen < 1e-6 || hLen < 1e-6) return null
  return angleBetween(forearm, hand)
}

/**
 * Trunk rotation (transverse, low reliability): signed twist of the shoulder
 * line relative to the hip line about the patient's up axis. 0° = shoulders
 * square over the pelvis.
 */
const trunkRotation: MeasureFn = (pose, bodyFrame) => {
  if (bodyFrame == null) return null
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
  return signedAngleAround(shoulderLine, hipLine, bodyFrame.up)
}

/**
 * Hip internal/external rotation, seated with knee at 90° (low reliability):
 * the shank hangs from the knee and swings mediolaterally as the hip
 * rotates. Measured as the frontal-plane angle of the shank (knee→ankle)
 * away from straight-down. 0° = shank vertical (neutral).
 */
const hipRotationSeated: MeasureFn = (pose, bodyFrame, side) => {
  if (bodyFrame == null) return null
  const lm = resolveSide(pose, side, (s) => [s.knee, s.ankle])
  if (lm == null || !visW(pose, [lm.knee, lm.ankle])) return null
  const shank = sub(wv(pose.world, lm.ankle), wv(pose.world, lm.knee))
  const down = -dot(shank, bodyFrame.up)
  const lateral = Math.abs(dot(shank, bodyFrame.mediolateral))
  if (down < 1e-9 && lateral < 1e-9) return null
  return Math.atan2(lateral, down) * RAD2DEG
}

/**
 * Ankle inversion/eversion proxy (coarse): mediolateral swing of the foot's
 * long axis (heel→foot_index) as the sole tilts in/out. 0° = foot axis in
 * the sagittal plane. Only two foot landmarks exist, so this is a
 * directional proxy, not goniometry.
 */
const ankleInversionEversion: MeasureFn = (pose, bodyFrame, side) => {
  if (bodyFrame == null) return null
  const lm = resolveSide(pose, side, (s) => [s.heel, s.foot])
  if (lm == null || !visW(pose, [lm.heel, lm.foot])) return null
  const foot = normalize(sub(wv(pose.world, lm.foot), wv(pose.world, lm.heel)))
  if (foot[0] === 0 && foot[1] === 0 && foot[2] === 0) return null
  const lateral = Math.max(-1, Math.min(1, dot(foot, bodyFrame.mediolateral)))
  return Math.asin(Math.abs(lateral)) * RAD2DEG
}

/** Interior knee angle for one side via the standard hip–knee–ankle triple. */
function kneeAngle(pose: PoseResult, lm: SideLandmarks): number | null {
  return jointAngle(pose, { vertex: lm.knee, a: lm.hip, b: lm.ankle })
}

/** Interior hip angle for one side via the shoulder–hip–knee triple. */
function hipAngle(pose: PoseResult, lm: SideLandmarks): number | null {
  return jointAngle(pose, { vertex: lm.hip, a: lm.shoulder, b: lm.knee })
}

/** Mean of the available per-side values; null when neither side is usable. */
function meanOfSides(l: number | null, r: number | null): number | null {
  if (l != null && r != null) return (l + r) / 2
  return l ?? r
}

/**
 * Squat primary stream: interior knee angle (180° standing → smaller when
 * deep). 'center' (bilateral squat) averages both knees; an explicit side
 * measures that knee only (symmetry comes from capturing left vs right).
 */
const squatKneeAngle: MeasureFn = (pose, _bodyFrame, side) => {
  if (side === 'left') return kneeAngle(pose, LEFT)
  if (side === 'right') return kneeAngle(pose, RIGHT)
  return meanOfSides(kneeAngle(pose, LEFT), kneeAngle(pose, RIGHT))
}

/**
 * Sit-to-stand primary stream: interior hip angle (shoulder–hip–knee;
 * ~90° seated → ~180° standing). Rep counting over this stream yields the
 * sit-to-stand count.
 */
const stsHipAngle: MeasureFn = (pose, _bodyFrame, side) => {
  if (side === 'left') return hipAngle(pose, LEFT)
  if (side === 'right') return hipAngle(pose, RIGHT)
  return meanOfSides(hipAngle(pose, LEFT), hipAngle(pose, RIGHT))
}

/**
 * Single-leg balance primary stream: pelvic-centre sway, measured as the
 * signed inclination of the stance-ankle→mid-hip line from the image
 * vertical (screen space — the camera's vertical is the gravity reference).
 * The spread of this stream over the hold quantifies postural sway.
 */
const balanceSway: MeasureFn = (pose, _bodyFrame, side) => {
  const lm = resolveSide(pose, side, (s) => [s.ankle])
  if (lm == null) return null
  const hips = [PoseLandmark.LEFT_HIP, PoseLandmark.RIGHT_HIP]
  if (!visS(pose, [...hips, lm.ankle])) return null
  const s = pose.screen
  const hipMidX = (s[PoseLandmark.LEFT_HIP].x + s[PoseLandmark.RIGHT_HIP].x) / 2
  const hipMidY = (s[PoseLandmark.LEFT_HIP].y + s[PoseLandmark.RIGHT_HIP].y) / 2
  const dx = hipMidX - s[lm.ankle].x
  const dyUp = -(hipMidY - s[lm.ankle].y)
  if (dyUp <= 1e-9) return null
  return Math.atan2(dx, dyUp) * RAD2DEG
}

/**
 * Trendelenburg primary stream: contralateral pelvic drop (deg). The hip
 * line's tilt from the image horizontal, signed so POSITIVE = the hip
 * opposite the stance leg sits LOWER (positive Trendelenburg sign).
 */
const pelvicDrop: MeasureFn = (pose, _bodyFrame, side) => {
  const hips = [PoseLandmark.LEFT_HIP, PoseLandmark.RIGHT_HIP]
  if (!visS(pose, hips)) return null
  const s = pose.screen
  const dx = Math.abs(s[PoseLandmark.LEFT_HIP].x - s[PoseLandmark.RIGHT_HIP].x)
  if (dx < 1e-9) return null
  // Positive = left hip higher (screen y grows downward).
  const leftUp = -(s[PoseLandmark.LEFT_HIP].y - s[PoseLandmark.RIGHT_HIP].y)
  const tiltDeg = Math.atan2(leftUp, dx) * RAD2DEG
  if (side === 'left') return tiltDeg // stance left: + when right hip drops
  if (side === 'right') return -tiltDeg // stance right: + when left hip drops
  return Math.abs(tiltDeg)
}

/* ============================================================
   ScanFns — multi-metric static posture scans (metric → deg)
   ============================================================ */

/** Screen midpoint of two landmarks, or null below the visibility gate. */
function screenMid(pose: PoseResult, a: PoseLandmark, b: PoseLandmark): { x: number; y: number } | null {
  if (!visS(pose, [a, b])) return null
  const s = pose.screen
  return { x: (s[a].x + s[b].x) / 2, y: (s[a].y + s[b].y) / 2 }
}

/** Absolute inclination (deg) of the line from→to away from the image vertical. */
function inclinationFromVerticalDeg(from: { x: number; y: number }, to: { x: number; y: number }): number | null {
  const dx = to.x - from.x
  const dyUp = -(to.y - from.y)
  if (Math.abs(dx) < 1e-12 && Math.abs(dyUp) < 1e-12) return null
  return Math.abs(Math.atan2(dx, dyUp) * RAD2DEG)
}

/**
 * Sagittal posture profile (side view). Metrics:
 * - cva            craniovertebral angle (deg; < ~50 flags forward head)
 * - protraction    rounded-shoulder proxy: how far the shoulder falls out of
 *                  the ear→hip line = 180° − angle(ear, shoulder, hip)
 * - kyphosis_proxy forward inclination of the trunk midline from vertical
 * - lordosis_proxy trunk-on-thigh sagittal deviation from a neutral 180°
 * All proxies — BlazePose has no spine landmarks (see Part E-overlay).
 */
const sagittalProfile: ScanFn = (pose) => {
  if (!pose.present) return null
  const out: Record<string, number> = {}

  const cva = craniovertebralAngle(pose)
  if (cva != null) out.cva = cva

  // Best-visible side for the ear–shoulder–hip chain (side facing the camera).
  const bySide = (lm: SideLandmarks): number =>
    [lm.ear, lm.shoulder, lm.hip].reduce((acc, i) => acc + (pose.world[i]?.visibility ?? 0), 0)
  const lm = bySide(LEFT) >= bySide(RIGHT) ? LEFT : RIGHT
  if (visW(pose, [lm.ear, lm.shoulder, lm.hip])) {
    const w = pose.world
    out.protraction = 180 - angleAtVertex(wv(w, lm.ear), wv(w, lm.shoulder), wv(w, lm.hip))
  }

  const shoulderMid = screenMid(pose, PoseLandmark.LEFT_SHOULDER, PoseLandmark.RIGHT_SHOULDER)
  const hipMid = screenMid(pose, PoseLandmark.LEFT_HIP, PoseLandmark.RIGHT_HIP)
  if (shoulderMid != null && hipMid != null) {
    const trunkLean = inclinationFromVerticalDeg(hipMid, shoulderMid)
    if (trunkLean != null) out.kyphosis_proxy = trunkLean
  }

  if (visW(pose, [lm.knee, lm.hip, PoseLandmark.LEFT_SHOULDER, PoseLandmark.RIGHT_SHOULDER, PoseLandmark.LEFT_HIP, PoseLandmark.RIGHT_HIP])) {
    const w = pose.world
    const shoulderMidW = midpoint(wv(w, PoseLandmark.LEFT_SHOULDER), wv(w, PoseLandmark.RIGHT_SHOULDER))
    const hipMidW = midpoint(wv(w, PoseLandmark.LEFT_HIP), wv(w, PoseLandmark.RIGHT_HIP))
    out.lordosis_proxy = 180 - angleAtVertex(shoulderMidW, hipMidW, wv(w, lm.knee))
  }

  return Object.keys(out).length > 0 ? out : null
}

/**
 * Frontal posture scan (front view). Metrics:
 * - shoulder_level   shoulder-line tilt from horizontal (deg)
 * - pelvic_obliquity hip-line tilt from horizontal (deg)
 * - head_tilt        ear-line tilt from horizontal (deg)
 * - lateral_spine    lateral deviation of the mid-shoulder→mid-hip midline
 *                    from vertical (deg) — scoliosis screen PROXY only
 */
const frontalPosture: ScanFn = (pose) => {
  if (!pose.present) return null
  const out: Record<string, number> = {}

  const shoulderLevel = shoulderLevelDeg(pose)
  if (shoulderLevel != null) out.shoulder_level = shoulderLevel

  const pelvicObliquity = pelvicTiltDeg(pose)
  if (pelvicObliquity != null) out.pelvic_obliquity = pelvicObliquity

  const headTilt = lateralNeckTiltDeg(pose)
  if (headTilt != null) out.head_tilt = headTilt

  const shoulderMid = screenMid(pose, PoseLandmark.LEFT_SHOULDER, PoseLandmark.RIGHT_SHOULDER)
  const hipMid = screenMid(pose, PoseLandmark.LEFT_HIP, PoseLandmark.RIGHT_HIP)
  if (shoulderMid != null && hipMid != null) {
    const lateralSpine = inclinationFromVerticalDeg(hipMid, shoulderMid)
    if (lateralSpine != null) out.lateral_spine = lateralSpine
  }

  return Object.keys(out).length > 0 ? out : null
}

/* ============================================================
   Registries (resolved by the capture loop via MovementDef.measure)
   ============================================================ */

const MEASURES: Record<string, MeasureFn> = {
  cva: cvaMeasure,
  shoulder_horizontal: shoulderHorizontal,
  shoulder_rotation_elbow90: shoulderRotationElbow90,
  wrist_flexion: wristAngulation,
  wrist_deviation: wristAngulation,
  trunk_rotation: trunkRotation,
  hip_rotation_seated: hipRotationSeated,
  ankle_inversion_eversion: ankleInversionEversion,
  squat_knee_angle: squatKneeAngle,
  sts_hip_angle: stsHipAngle,
  balance_sway: balanceSway,
  pelvic_drop: pelvicDrop
}

const SCANS: Record<string, ScanFn> = {
  sagittal_profile: sagittalProfile,
  frontal_posture: frontalPosture
}

/** Resolve a named measure fn; undefined → caller uses primaryAngle. */
export const getMeasure = (name: string | undefined): MeasureFn | undefined =>
  name ? MEASURES[name] : undefined

/** Resolve a named posture-scan fn. */
export const getScan = (name: string | undefined): ScanFn | undefined =>
  name ? SCANS[name] : undefined

/* ============================================================
   Derived skeleton (Part E-overlay) — neck / spine midline / pelvis centre.
   BlazePose has no neck or spine landmarks; the overlay draws these derived
   points+segments alongside the 33 raw landmarks. Each point is null unless
   ALL of its source landmarks clear the caller's minVisibility, so derived
   geometry drops out only when its sources are genuinely occluded.
   ============================================================ */

/** Fraction of the way from mid-ear toward mid-shoulder for the C7 proxy. */
const NECK_BASE_T = 0.85

/** Midpoint of two screen landmarks as a derived Landmark2D (visibility = min). */
function derivedMid(pose: PoseResult, a: PoseLandmark, b: PoseLandmark, minVisibility: number): Landmark2D | null {
  const s = pose.screen
  const la = s[a]
  const lb = s[b]
  if (la == null || lb == null) return null
  if (la.visibility < minVisibility || lb.visibility < minVisibility) return null
  return {
    x: (la.x + lb.x) / 2,
    y: (la.y + lb.y) / 2,
    z: (la.z + lb.z) / 2,
    visibility: Math.min(la.visibility, lb.visibility)
  }
}

/** Linear interpolation between two derived points (t=0 → a, t=1 → b). */
function lerpPoint(a: Landmark2D, b: Landmark2D, t: number): Landmark2D {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    visibility: Math.min(a.visibility, b.visibility)
  }
}

export const deriveSkeleton: DeriveSkeleton = (pose, minVisibility) => {
  const empty: DerivedSkeleton = {
    earMid: null,
    shoulderMid: null,
    neckBase: null,
    midTrunk: null,
    hipMid: null,
    segments: []
  }
  if (!pose.present || pose.screen.length < 33) return empty

  const earMid = derivedMid(pose, PoseLandmark.LEFT_EAR, PoseLandmark.RIGHT_EAR, minVisibility)
  const shoulderMid = derivedMid(pose, PoseLandmark.LEFT_SHOULDER, PoseLandmark.RIGHT_SHOULDER, minVisibility)
  const hipMid = derivedMid(pose, PoseLandmark.LEFT_HIP, PoseLandmark.RIGHT_HIP, minVisibility)

  // C7 / cervicothoracic proxy: on the mid-ear→mid-shoulder line, at the
  // shoulder end (NECK_BASE_T of the way down the neck).
  const neckBase = earMid != null && shoulderMid != null ? lerpPoint(earMid, shoulderMid, NECK_BASE_T) : null
  const midTrunk = shoulderMid != null && hipMid != null ? lerpPoint(shoulderMid, hipMid, 0.5) : null

  type PointKey = keyof Omit<DerivedSkeleton, 'segments'>
  const points: Record<PointKey, Landmark2D | null> = { earMid, shoulderMid, neckBase, midTrunk, hipMid }
  const candidates: [PointKey, PointKey][] = [
    ['earMid', 'shoulderMid'], // neck: mid-ear → mid-shoulder
    ['shoulderMid', 'midTrunk'], // spine midline, upper half
    ['midTrunk', 'hipMid'] // spine midline, lower half → pelvis centre
  ]
  const segments = candidates.filter(([a, b]) => points[a] != null && points[b] != null)

  return { earMid, shoulderMid, neckBase, midTrunk, hipMid, segments }
}
