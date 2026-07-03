/* ============================================================
   Rep counting + ROM tracking (§8.7).

   RepCounter: generic peak/valley detection on a scalar angle stream with
   hysteresis. One flex-then-return cycle = one rep. It is movement-agnostic:
   feed it whatever scalar the active movement produces (goniometric angle,
   plane excursion, …). Hysteresis (a dead-band around the mid-point) rejects
   jitter so a noisy signal near threshold does not over-count.

   RomTracker: maintains RomState (current / min / max / excursion / reps) as
   angles stream in, delegating rep counting to a RepCounter.
   ============================================================ */
import type { RomState } from '../../shared/types'

export interface RepCounterOptions {
  /**
   * Hysteresis band (degrees). The signal must rise this far above its running
   * valley to arm a "flexed" state, then fall this far below its running peak
   * to complete a rep. Larger = fewer, more deliberate reps counted.
   */
  hysteresisDeg?: number
  /**
   * Minimum peak-to-valley excursion (deg) for a movement to qualify as a rep.
   * Filters out tiny wobbles. Defaults to 4× hysteresis.
   */
  minExcursionDeg?: number
}

type Phase = 'idle' | 'rising' | 'falling'

/**
 * Peak/valley rep detector with hysteresis.
 *
 * State machine over the incoming scalar:
 *   idle    → waiting for the first sample to seed the baseline.
 *   rising  → signal has climbed > hysteresis above the last valley; we are in
 *             the flexion half of a rep and tracking the peak.
 *   falling → signal has dropped > hysteresis below the peak; on completing the
 *             return (dropping >= minExcursion below the peak from its valley),
 *             count one rep.
 */
export class RepCounter {
  private readonly hysteresis: number
  private readonly minExcursion: number

  private phase: Phase = 'idle'
  private valley = 0
  private peak = 0
  private reps = 0

  constructor(opts: RepCounterOptions = {}) {
    this.hysteresis = opts.hysteresisDeg ?? 8
    this.minExcursion = opts.minExcursionDeg ?? (opts.hysteresisDeg ?? 8) * 4
  }

  /** Feed one sample; returns the total rep count so far. */
  update(deg: number): number {
    if (!Number.isFinite(deg)) return this.reps

    switch (this.phase) {
      case 'idle':
        // Seed the baseline valley and wait for the first real flexion.
        this.valley = deg
        this.peak = deg
        this.phase = 'rising'
        break

      case 'rising':
        // Climbing toward the flexed peak. Keep the highest value seen and let
        // the valley track any dip that happens before we've committed to a rep.
        if (deg > this.peak) this.peak = deg
        if (deg < this.valley && this.peak - this.valley < this.minExcursion) {
          this.valley = deg
        }
        // Once we've flexed a full excursion above the valley AND begun to come
        // back down by the hysteresis band, we're returning.
        if (
          this.peak - this.valley >= this.minExcursion &&
          deg <= this.peak - this.hysteresis
        ) {
          this.phase = 'falling'
        }
        break

      case 'falling':
        // Returning toward the baseline. A full return (back within hysteresis
        // of the starting valley) completes one flex-then-return rep.
        if (deg > this.peak) {
          // Reversed back up before completing — treat as a new, higher peak.
          this.peak = deg
          this.phase = 'rising'
          break
        }
        if (deg <= this.valley + this.hysteresis) {
          this.reps += 1
          // Start the next cycle from this bottom.
          this.valley = deg
          this.peak = deg
          this.phase = 'rising'
        }
        break
    }
    return this.reps
  }

  get count(): number {
    return this.reps
  }

  reset(): void {
    this.phase = 'idle'
    this.valley = 0
    this.peak = 0
    this.reps = 0
  }
}

/**
 * Maintains live ROM state for the active movement: current angle, running
 * min/max, excursion (max − min) and rep count.
 */
export class RomTracker {
  private current = 0
  private min = Number.POSITIVE_INFINITY
  private max = Number.NEGATIVE_INFINITY
  private readonly repCounter: RepCounter

  constructor(opts: RepCounterOptions = {}) {
    this.repCounter = new RepCounter(opts)
  }

  /** Feed one angle sample (deg). Ignores non-finite values. */
  update(deg: number): RomState {
    if (Number.isFinite(deg)) {
      this.current = deg
      if (deg < this.min) this.min = deg
      if (deg > this.max) this.max = deg
      this.repCounter.update(deg)
    }
    return this.state
  }

  get state(): RomState {
    const hasData = this.max >= this.min
    return {
      currentDeg: this.current,
      minDeg: hasData ? this.min : 0,
      maxDeg: hasData ? this.max : 0,
      excursionDeg: hasData ? this.max - this.min : 0,
      reps: this.repCounter.count
    }
  }

  reset(): void {
    this.current = 0
    this.min = Number.POSITIVE_INFINITY
    this.max = Number.NEGATIVE_INFINITY
    this.repCounter.reset()
  }
}
