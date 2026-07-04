/* ============================================================
   Per-frame quality assessment (WS1 steps 3–5).

   WHY: a monocular pose stream fails in ways an instantaneous angle cannot
   reveal — depth collapses (limbs "stretch"/"shrink"), landmarks drift when
   occluded, and mid-swing frames masquerade as end-range. This assessor
   scores every frame so the aggregator can weight or reject it:

   · Segment-length sanity — real limb lengths are constant. We keep a
     running median of eight limb segments (upper arm / forearm / thigh /
     shank, both sides) from the WORLD landmarks; a frame whose segment
     deviates from the median by more than settings.segmentSanityTolerance
     (fractional) is depth-untrustworthy → segmentSanityOk = false.
     The median (not mean) makes the baseline itself robust to the very
     glitches we are trying to catch.

   · Visibility — mean MediaPipe visibility of the landmarks the active
     measurement actually uses (the movement's joint triple), so an occluded
     contralateral arm cannot penalise an elbow measurement.

   · Angular velocity + pause — d(angle)/dt from consecutive samples.
     "Paused" requires |velocity| < settings.pauseVelocityDegS SUSTAINED for
     PAUSE_SUSTAIN_MS, because a sweep's turning point also passes through
     zero velocity for a single frame.

   · Weight ∈ [0,1] — visibility, zeroed by a sanity failure, and zeroed by
     statistical outlier rejection: an angle further than OUTLIER_MAD_K
     MADs from the recent window's median is a glitch, not a reading.
   ============================================================ */
import type { FrameQuality, QualityAssessor } from '@shared/pipeline'
import type { AppSettings, MovementDef, PoseResult, Side, WorldLandmark } from '@shared/types'
import { PoseLandmark } from '@shared/types'

/** |velocity| must stay under the pause threshold this long to count as paused. */
export const PAUSE_SUSTAIN_MS = 250
/** Gap (ms) after which velocity/pause history is stale and restarts. */
const VELOCITY_GAP_RESET_MS = 500

/** Ring capacity for the running segment-length medians (~3 s at 30 fps). */
const SEGMENT_WINDOW = 90
/** Segment samples required before sanity failures are reported. */
const SEGMENT_WARMUP = 10
/** Both endpoints must be at least this visible for a segment to count. */
const SEGMENT_MIN_VISIBILITY = 0.5

/** Recent-angle window for outlier rejection (~1 s at 30 fps). */
const OUTLIER_WINDOW = 30
/** Angle samples required before outlier rejection activates. */
const OUTLIER_WARMUP = 8
/** Reject an angle further than this many MADs from the window median. */
const OUTLIER_MAD_K = 2.5
/** MAD floor (deg) so a perfectly steady window cannot reject everything. */
const OUTLIER_MAD_FLOOR_DEG = 0.75

/** The limb segments whose lengths must stay constant (world space). */
const SEGMENTS: ReadonlyArray<readonly [PoseLandmark, PoseLandmark]> = [
  [PoseLandmark.LEFT_SHOULDER, PoseLandmark.LEFT_ELBOW], // upper arm L
  [PoseLandmark.RIGHT_SHOULDER, PoseLandmark.RIGHT_ELBOW], // upper arm R
  [PoseLandmark.LEFT_ELBOW, PoseLandmark.LEFT_WRIST], // forearm L
  [PoseLandmark.RIGHT_ELBOW, PoseLandmark.RIGHT_WRIST], // forearm R
  [PoseLandmark.LEFT_HIP, PoseLandmark.LEFT_KNEE], // thigh L
  [PoseLandmark.RIGHT_HIP, PoseLandmark.RIGHT_KNEE], // thigh R
  [PoseLandmark.LEFT_KNEE, PoseLandmark.LEFT_ANKLE], // shank L
  [PoseLandmark.RIGHT_KNEE, PoseLandmark.RIGHT_ANKLE] // shank R
]

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** Bounded FIFO of recent samples with an O(n log n) median (n is small). */
class RunningMedian {
  private readonly values: number[] = []
  constructor(private readonly capacity: number) {}

  push(value: number): void {
    this.values.push(value)
    if (this.values.length > this.capacity) this.values.shift()
  }

  get count(): number {
    return this.values.length
  }

  median(): number | null {
    return this.values.length === 0 ? null : median(this.values)
  }

  /** Median absolute deviation from the window median. */
  mad(): number | null {
    const med = this.median()
    if (med === null) return null
    return median(this.values.map((v) => Math.abs(v - med)))
  }

  reset(): void {
    this.values.length = 0
  }
}

function distance(a: WorldLandmark, b: WorldLandmark): number {
  const dx = a.x - b.x
  const dy = a.y - b.y
  const dz = a.z - b.z
  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

/**
 * Stateful per-movement quality assessor implementing the frozen
 * `QualityAssessor` contract. Owns the running segment medians, the
 * velocity/pause tracker and the recent-angle outlier window; create one
 * per active movement+side and reset() when the movement changes.
 */
export class MovementQualityAssessor implements QualityAssessor {
  /** Landmarks whose visibility defines this measurement's visibility score. */
  private readonly watchedLandmarks: PoseLandmark[]
  private readonly segmentMedians = SEGMENTS.map(() => new RunningMedian(SEGMENT_WINDOW))
  private readonly recentAngles = new RunningMedian(OUTLIER_WINDOW)

  private prevAngleDeg: number | null = null
  private prevAngleTimestampMs = 0
  private lastVelocityDegS = Number.NaN
  /** Timestamp when |velocity| first dropped below the pause threshold. */
  private stillSinceMs: number | null = null

  constructor(
    movement: MovementDef,
    side: Side | 'center',
    private readonly settings: AppSettings
  ) {
    // The landmarks "in play": the joint triple this movement measures for
    // the chosen side. Centre-line movements fall back to the 'center' spec;
    // movements with no triple (named-measure scans) fall back to every
    // landmark any of their joint specs references, else the segment set.
    const spec = movement.joints[side] ?? movement.joints.center
    if (spec) {
      this.watchedLandmarks = [spec.vertex, spec.a, spec.b]
    } else {
      const all = Object.values(movement.joints).flatMap((j) => [j.vertex, j.a, j.b])
      this.watchedLandmarks = all.length > 0 ? [...new Set(all)] : SEGMENTS.flatMap((s) => [...s])
    }
  }

  assess(pose: PoseResult, angleDeg: number | null, timestampMs: number): FrameQuality {
    // No detection: nothing to score. Velocity history is left intact — the
    // gap check below restarts it if the dropout was long.
    if (!pose.present || pose.world.length === 0) {
      return {
        visibility: 0,
        segmentSanityOk: true,
        angularVelocityDegS: Number.NaN,
        paused: false,
        weight: 0
      }
    }

    const visibility = this.meanVisibility(pose)
    const segmentSanityOk = this.checkSegments(pose)
    const angularVelocityDegS = this.updateVelocity(angleDeg, timestampMs)
    const paused = this.updatePause(angularVelocityDegS, timestampMs)
    const weight = this.computeWeight(angleDeg, visibility, segmentSanityOk)

    // Record the angle for the NEXT frame's outlier window only after this
    // frame has been judged, and only if it wasn't itself rejected — one
    // glitch must not seed the baseline that vets its successors.
    if (angleDeg !== null && Number.isFinite(angleDeg) && weight > 0) {
      this.recentAngles.push(angleDeg)
    }

    return { visibility, segmentSanityOk, angularVelocityDegS, paused, weight }
  }

  reset(): void {
    for (const m of this.segmentMedians) m.reset()
    this.recentAngles.reset()
    this.prevAngleDeg = null
    this.prevAngleTimestampMs = 0
    this.lastVelocityDegS = Number.NaN
    this.stillSinceMs = null
  }

  /* ---------- internals ---------- */

  private meanVisibility(pose: PoseResult): number {
    let sum = 0
    for (const i of this.watchedLandmarks) sum += pose.world[i]?.visibility ?? 0
    return clamp01(sum / this.watchedLandmarks.length)
  }

  /**
   * Compare each sufficiently-visible limb segment against its running
   * median. The current length is judged BEFORE being pushed, so a glitched
   * frame cannot soften the very baseline that convicts it (the median
   * absorbs it harmlessly afterwards).
   */
  private checkSegments(pose: PoseResult): boolean {
    let ok = true
    SEGMENTS.forEach(([a, b], i) => {
      const la = pose.world[a]
      const lb = pose.world[b]
      if (!la || !lb) return
      if (la.visibility < SEGMENT_MIN_VISIBILITY || lb.visibility < SEGMENT_MIN_VISIBILITY) return
      const len = distance(la, lb)
      if (len <= 0) return
      const tracker = this.segmentMedians[i]
      const med = tracker.median()
      if (med !== null && med > 0 && tracker.count >= SEGMENT_WARMUP) {
        if (Math.abs(len - med) / med > this.settings.segmentSanityTolerance) ok = false
      }
      tracker.push(len)
    })
    return ok
  }

  /** deg/s from consecutive fed angles; NaN until two samples exist. */
  private updateVelocity(angleDeg: number | null, timestampMs: number): number {
    if (angleDeg === null || !Number.isFinite(angleDeg)) {
      // No angle this frame → no velocity this frame, and the pause streak
      // cannot be trusted to continue.
      this.stillSinceMs = null
      return Number.NaN
    }
    if (this.prevAngleDeg !== null) {
      const dtMs = timestampMs - this.prevAngleTimestampMs
      if (dtMs > VELOCITY_GAP_RESET_MS) {
        // Stale history: restart as if this were the first sample.
        this.lastVelocityDegS = Number.NaN
        this.stillSinceMs = null
      } else if (dtMs > 0) {
        this.lastVelocityDegS = ((angleDeg - this.prevAngleDeg) / dtMs) * 1000
      }
      // dtMs === 0 → keep the previous estimate rather than divide by zero.
    }
    this.prevAngleDeg = angleDeg
    this.prevAngleTimestampMs = timestampMs
    return this.lastVelocityDegS
  }

  /** Paused = |velocity| below threshold for PAUSE_SUSTAIN_MS, unbroken. */
  private updatePause(velocityDegS: number, timestampMs: number): boolean {
    if (!Number.isFinite(velocityDegS) || Math.abs(velocityDegS) >= this.settings.pauseVelocityDegS) {
      this.stillSinceMs = null
      return false
    }
    if (this.stillSinceMs === null) this.stillSinceMs = timestampMs
    return timestampMs - this.stillSinceMs >= PAUSE_SUSTAIN_MS
  }

  /**
   * Aggregation weight: visibility, hard-zeroed by (a) no angle, (b) a
   * segment-sanity failure, (c) the angle sitting > OUTLIER_MAD_K MADs from
   * the recent window's median. Soft factors multiply; hard failures zero —
   * a rejected frame must contribute nothing, not merely little.
   */
  private computeWeight(
    angleDeg: number | null,
    visibility: number,
    segmentSanityOk: boolean
  ): number {
    if (angleDeg === null || !Number.isFinite(angleDeg)) return 0
    if (!segmentSanityOk) return 0
    if (this.isOutlier(angleDeg)) return 0
    return clamp01(visibility)
  }

  private isOutlier(angleDeg: number): boolean {
    if (this.recentAngles.count < OUTLIER_WARMUP) return false
    const med = this.recentAngles.median()
    const mad = this.recentAngles.mad()
    if (med === null || mad === null) return false
    const threshold = OUTLIER_MAD_K * Math.max(mad, OUTLIER_MAD_FLOOR_DEG)
    return Math.abs(angleDeg - med) > threshold
  }
}

/** Factory used by index.ts (frozen signature there). */
export function makeQualityAssessor(
  movement: MovementDef,
  side: Side | 'center',
  settings: AppSettings
): QualityAssessor {
  return new MovementQualityAssessor(movement, side, settings)
}
