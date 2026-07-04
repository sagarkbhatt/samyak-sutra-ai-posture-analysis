/* ============================================================
   Hold-to-measure aggregator (WS1 step 2).

   WHY: a single instantaneous frame is the least trustworthy number the
   pipeline can produce — it carries jitter, depth glitches and mid-swing
   values. Clinical goniometry reads a HELD end-range, so the capture flow
   mirrors that: the doctor arms a capture, the patient holds, and the
   logged value aggregates a whole window of vetted frames.

   Phase machine (driven purely by the timestamps fed to push(), so it works
   identically in tests and against the wall clock):

     idle ──begin()──▶ countdown ──(captureCountdownMs)──▶ sampling
       sampling ──(captureWindowMs)──▶ done | failed
       any ──cancel()──▶ idle

   During 'sampling', frames with a usable angle and weight > 0 are
   collected. At close:

   · Paused-preferred — if enough samples were taken while the joint was
     genuinely paused (velocity-gated, WS1 step 5), ONLY those are used;
     mid-swing samples merely pad the count when the patient never settles.
   · Value = WEIGHTED MEDIAN of the accepted samples — robust to any
     stragglers the per-frame gates missed, unlike a weighted mean.
   · confidence combines sample count (vs captureMinSamples), spread
     (stdDevDeg) and mean frame weight.
   · < captureMinSamples accepted → 'failed' (never a low-quality number).
   ============================================================ */
import type {
  CaptureOutcome,
  CaptureProgress,
  FrameQuality,
  MeasurementAggregator
} from '@shared/pipeline'
import type { AppSettings } from '@shared/types'

/** stdDev (deg) at which the spread factor of confidence halves. */
const SPREAD_HALF_CONFIDENCE_DEG = 5
/** Accepted-sample count (× captureMinSamples) that earns full count factor. */
const FULL_CONFIDENCE_COUNT_FACTOR = 2

interface Sample {
  angleDeg: number
  weight: number
  paused: boolean
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

/**
 * Weighted median: the value at which the cumulative weight first reaches
 * half the total. Falls back to the middle sample when weights degenerate.
 */
function weightedMedian(samples: Sample[]): number {
  const sorted = [...samples].sort((a, b) => a.angleDeg - b.angleDeg)
  const total = sorted.reduce((sum, s) => sum + s.weight, 0)
  if (total <= 0) return sorted[Math.floor(sorted.length / 2)].angleDeg
  let cumulative = 0
  for (const s of sorted) {
    cumulative += s.weight
    if (cumulative >= total / 2) return s.angleDeg
  }
  return sorted[sorted.length - 1].angleDeg
}

/** Weighted standard deviation around the weighted mean (deg). */
function weightedStdDev(samples: Sample[]): number {
  const total = samples.reduce((sum, s) => sum + s.weight, 0)
  if (total <= 0) return 0
  const mean = samples.reduce((sum, s) => sum + s.weight * s.angleDeg, 0) / total
  const variance =
    samples.reduce((sum, s) => sum + s.weight * (s.angleDeg - mean) ** 2, 0) / total
  return Math.sqrt(variance)
}

/**
 * Hold-to-measure state machine implementing the frozen
 * `MeasurementAggregator` contract. One instance per capture button; begin()
 * re-arms it, so it is reusable across captures.
 */
export class HoldToMeasureAggregator implements MeasurementAggregator {
  private phase: CaptureProgress['phase'] = 'idle'
  private countdownEndsAt = 0
  private samplingEndsAt = 0
  private startedAt = 0
  private lastTimestampMs = 0
  private samples: Sample[] = []
  private _outcome: CaptureOutcome | null = null

  constructor(private readonly settings: AppSettings) {}

  begin(nowMs: number): void {
    this.samples = []
    this._outcome = null
    this.startedAt = nowMs
    this.lastTimestampMs = nowMs
    this.countdownEndsAt = nowMs + this.settings.captureCountdownMs
    // The sampling window is anchored to the countdown's scheduled end, not
    // to whichever frame happens to arrive first, so total capture duration
    // is stable regardless of frame pacing.
    this.samplingEndsAt = this.countdownEndsAt + this.settings.captureWindowMs
    this.phase = this.settings.captureCountdownMs > 0 ? 'countdown' : 'sampling'
  }

  cancel(): void {
    this.phase = 'idle'
    this.samples = []
    this._outcome = null
  }

  push(angleDeg: number | null, quality: FrameQuality, timestampMs: number): CaptureProgress {
    this.lastTimestampMs = timestampMs

    if (this.phase === 'countdown' && timestampMs >= this.countdownEndsAt) {
      this.phase = 'sampling'
    }

    if (this.phase === 'sampling') {
      if (timestampMs >= this.samplingEndsAt) {
        this.finalize(timestampMs)
      } else if (angleDeg !== null && Number.isFinite(angleDeg) && quality.weight > 0) {
        this.samples.push({ angleDeg, weight: quality.weight, paused: quality.paused })
      }
    }

    return this.progress
  }

  get progress(): CaptureProgress {
    return {
      phase: this.phase,
      remainingMs: this.remainingMs(),
      samplesCollected: this.samples.length,
      samplesTarget: this.settings.captureMinSamples
    }
  }

  get outcome(): CaptureOutcome | null {
    return this._outcome
  }

  /* ---------- internals ---------- */

  private remainingMs(): number {
    switch (this.phase) {
      case 'countdown':
        return Math.max(0, this.countdownEndsAt - this.lastTimestampMs)
      case 'sampling':
        return Math.max(0, this.samplingEndsAt - this.lastTimestampMs)
      default:
        return 0
    }
  }

  private finalize(endedAt: number): void {
    const paused = this.samples.filter((s) => s.paused)
    // Paused-preferred: a genuinely held end-range beats mid-swing padding.
    const accepted =
      paused.length >= this.settings.captureMinSamples ? paused : this.samples

    if (accepted.length < this.settings.captureMinSamples) {
      this.phase = 'failed'
      this._outcome = null
      return
    }

    const valueDeg = weightedMedian(accepted)
    const stdDevDeg = weightedStdDev(accepted)
    const meanWeight = accepted.reduce((sum, s) => sum + s.weight, 0) / accepted.length
    const countFactor = Math.min(
      1,
      accepted.length / (FULL_CONFIDENCE_COUNT_FACTOR * this.settings.captureMinSamples)
    )
    const spreadFactor = 1 / (1 + stdDevDeg / SPREAD_HALF_CONFIDENCE_DEG)

    this._outcome = {
      valueDeg,
      sampleCount: accepted.length,
      stdDevDeg,
      confidence: clamp01(countFactor * spreadFactor * meanWeight),
      startedAt: this.startedAt,
      endedAt
    }
    this.phase = 'done'
  }
}

/** Factory used by index.ts (frozen signature there). */
export function makeMeasurementAggregator(settings: AppSettings): MeasurementAggregator {
  return new HoldToMeasureAggregator(settings)
}
