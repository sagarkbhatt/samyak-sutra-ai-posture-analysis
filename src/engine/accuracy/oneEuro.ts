/* ============================================================
   One-Euro landmark filter (WS1 step 1).

   WHY One-Euro: a plain low-pass filter forces a lag/jitter trade-off —
   smooth enough for a steady hold means visibly laggy on a fast sweep.
   One-Euro (Casiez et al. 2012) adapts its cutoff to the signal's speed:
   near-still landmarks get a low cutoff (strong smoothing, kills the
   MediaPipe jitter that dominates goniometric error at end-range holds)
   while fast-moving landmarks get a high cutoff (little smoothing, so ROM
   sweeps are not under-read by lag).

   One independent filter channel per landmark coordinate, on BOTH streams:
   33 world landmarks × x/y/z and 33 screen landmarks × x/y/z. World feeds
   the angle math, screen feeds the overlay — filtering both keeps what the
   doctor sees consistent with what gets measured.

   Timing comes from PoseResult.timestampMs. Frames with pose.present ===
   false pass through untouched (there is nothing meaningful to smooth), and
   any gap longer than GAP_RESET_MS between filtered frames resets state so
   a stale history cannot drag the first fresh landmark toward an old pose.
   ============================================================ */
import type { LandmarkFilter } from '@shared/pipeline'
import type {
  AppSettings,
  Landmark2D,
  OneEuroParams,
  PoseResult,
  WorldLandmark
} from '@shared/types'

/** Gap (ms) between filtered frames beyond which filter state is stale. */
export const GAP_RESET_MS = 500

const LANDMARK_COUNT = 33
const COORDS_PER_LANDMARK = 3

/** Smoothing factor for a first-order low-pass at `cutoff` Hz over `dtS` s. */
function smoothingAlpha(dtS: number, cutoffHz: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz)
  return 1 / (1 + tau / dtS)
}

/**
 * One scalar One-Euro channel. Keeps the filtered value and the filtered
 * derivative; the derivative magnitude drives the adaptive cutoff
 * (cutoff = minCutoff + beta·|dx|).
 */
class OneEuroChannel {
  /** Last filtered value; null until the channel is seeded. */
  private x: number | null = null
  /** Low-passed derivative (units/s). */
  private dx = 0

  filter(value: number, dtS: number, params: OneEuroParams): number {
    if (this.x === null || dtS <= 0) {
      // First sample (or a non-advancing clock): seed and pass through.
      this.x = value
      this.dx = 0
      return value
    }
    // Derivative of the raw signal, smoothed at the (fixed) derivative cutoff.
    const dxRaw = (value - this.x) / dtS
    this.dx += smoothingAlpha(dtS, params.dCutoff) * (dxRaw - this.dx)
    // Speed-adaptive cutoff: still → minCutoff, fast → opens up with beta.
    const cutoff = params.minCutoff + params.beta * Math.abs(this.dx)
    this.x += smoothingAlpha(dtS, cutoff) * (value - this.x)
    return this.x
  }

  reset(): void {
    this.x = null
    this.dx = 0
  }
}

/**
 * One-Euro filter over full landmark streams, implementing the frozen
 * `LandmarkFilter` contract. `apply` never mutates its input — it returns a
 * new PoseResult so upstream consumers of the raw pose stay unaffected.
 */
export class OneEuroLandmarkFilter implements LandmarkFilter {
  private params: OneEuroParams
  private readonly worldChannels: OneEuroChannel[]
  private readonly screenChannels: OneEuroChannel[]
  /** timestampMs of the last frame actually filtered (for dt + gap reset). */
  private lastTimestampMs: number | null = null

  constructor(params: OneEuroParams) {
    this.params = { ...params }
    const channelCount = LANDMARK_COUNT * COORDS_PER_LANDMARK
    this.worldChannels = Array.from({ length: channelCount }, () => new OneEuroChannel())
    this.screenChannels = Array.from({ length: channelCount }, () => new OneEuroChannel())
  }

  apply(pose: PoseResult): PoseResult {
    // No detection → nothing meaningful to smooth. Do NOT advance the clock:
    // the absence interval counts toward the gap so a long dropout resets us.
    if (!pose.present || pose.world.length === 0) return pose

    if (
      this.lastTimestampMs !== null &&
      pose.timestampMs - this.lastTimestampMs > GAP_RESET_MS
    ) {
      // Long gap (tracking dropout / tab stall): history is stale, reseed.
      this.resetChannels()
    }

    const dtS =
      this.lastTimestampMs === null ? 0 : (pose.timestampMs - this.lastTimestampMs) / 1000
    this.lastTimestampMs = pose.timestampMs

    const world: WorldLandmark[] = pose.world.map((lm, i) => ({
      x: this.worldChannels[i * 3].filter(lm.x, dtS, this.params),
      y: this.worldChannels[i * 3 + 1].filter(lm.y, dtS, this.params),
      z: this.worldChannels[i * 3 + 2].filter(lm.z, dtS, this.params),
      visibility: lm.visibility
    }))
    const screen: Landmark2D[] = pose.screen.map((lm, i) => ({
      x: this.screenChannels[i * 3].filter(lm.x, dtS, this.params),
      y: this.screenChannels[i * 3 + 1].filter(lm.y, dtS, this.params),
      z: this.screenChannels[i * 3 + 2].filter(lm.z, dtS, this.params),
      visibility: lm.visibility
    }))

    return { world, screen, timestampMs: pose.timestampMs, present: pose.present }
  }

  reset(): void {
    this.resetChannels()
    this.lastTimestampMs = null
  }

  setParams(params: OneEuroParams): void {
    // Takes effect on the next apply(); no reset needed — the channels'
    // state (value + derivative) is parameter-independent.
    this.params = { ...params }
  }

  private resetChannels(): void {
    for (const c of this.worldChannels) c.reset()
    for (const c of this.screenChannels) c.reset()
  }
}

/** Factory used by index.ts (frozen signature there). */
export function makeLandmarkFilter(settings: AppSettings): LandmarkFilter {
  return new OneEuroLandmarkFilter(settings.oneEuro)
}
