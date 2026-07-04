/* Hold-to-measure aggregator: phase machine timing, weighted-median outcome,
   outlier exclusion via weight, paused-preferred selection, failure path. */
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/types'
import type { AppSettings } from '@shared/types'
import type { FrameQuality, MeasurementAggregator } from '@shared/pipeline'
import { createMeasurementAggregator } from '../index'
import { seededRandom } from './fixtures'

const DT_MS = 1000 / 30

/** Short windows keep the synthetic streams small. */
const SETTINGS: AppSettings = {
  ...DEFAULT_SETTINGS,
  captureCountdownMs: 300,
  captureWindowMs: 600,
  captureMinSamples: 5
}

/** FrameQuality shorthand for feeding the aggregator. */
function q(weight: number, paused = true): FrameQuality {
  return {
    visibility: weight,
    segmentSanityOk: weight > 0,
    angularVelocityDegS: paused ? 0 : 50,
    paused,
    weight
  }
}

/** Drive frames at 30 fps from t0 until (exclusive) tEnd. */
function feed(
  agg: MeasurementAggregator,
  t0: number,
  tEnd: number,
  angleAt: (tMs: number) => number | null,
  qualityAt: (tMs: number) => FrameQuality
): void {
  for (let t = t0; t < tEnd; t += DT_MS) {
    agg.push(angleAt(t), qualityAt(t), t)
  }
}

describe('HoldToMeasureAggregator — phase machine', () => {
  it('runs idle → countdown → sampling → done on the fed timestamps', () => {
    const agg = createMeasurementAggregator(SETTINGS)
    expect(agg.progress.phase).toBe('idle')

    agg.begin(0)
    expect(agg.progress.phase).toBe('countdown')

    // During the countdown nothing is collected, however good the frames.
    let p = agg.push(60, q(1), 100)
    expect(p.phase).toBe('countdown')
    expect(p.samplesCollected).toBe(0)
    expect(p.remainingMs).toBe(200)

    // Crossing the countdown boundary flips to sampling and collects.
    p = agg.push(60, q(1), 310)
    expect(p.phase).toBe('sampling')
    expect(p.samplesCollected).toBe(1)

    feed(agg, 310 + DT_MS, 900, () => 60, () => q(1))
    expect(agg.progress.phase).toBe('sampling')

    // First frame past the window end closes the capture.
    p = agg.push(60, q(1), 905)
    expect(p.phase).toBe('done')
    expect(agg.outcome).not.toBeNull()
    expect(agg.outcome?.startedAt).toBe(0)
    expect(agg.outcome?.endedAt).toBe(905)
  })

  it('reports samplesTarget = captureMinSamples', () => {
    const agg = createMeasurementAggregator(SETTINGS)
    expect(agg.progress.samplesTarget).toBe(SETTINGS.captureMinSamples)
  })

  it('cancel() returns to idle and clears any pending outcome', () => {
    const agg = createMeasurementAggregator(SETTINGS)
    agg.begin(0)
    agg.push(60, q(1), 350)
    agg.cancel()
    expect(agg.progress.phase).toBe('idle')
    expect(agg.outcome).toBeNull()
    // Pushing while idle is a no-op.
    expect(agg.push(60, q(1), 400).phase).toBe('idle')
  })

  it('is re-armable: begin() after done starts a fresh capture', () => {
    const agg = createMeasurementAggregator(SETTINGS)
    agg.begin(0)
    feed(agg, 300, 1000, () => 60, () => q(1))
    expect(agg.progress.phase).toBe('done')

    agg.begin(2000)
    expect(agg.progress.phase).toBe('countdown')
    expect(agg.outcome).toBeNull()
    feed(agg, 2300, 3000, () => 45, () => q(1))
    expect(agg.progress.phase).toBe('done')
    expect(agg.outcome?.valueDeg).toBe(45)
  })
})

describe('HoldToMeasureAggregator — aggregation', () => {
  it('recovers the true angle from a noisy plateau, rejecting weight-0 outliers', () => {
    const agg = createMeasurementAggregator(SETTINGS)
    const rand = seededRandom(11)
    agg.begin(0)
    let outlierCount = 0
    feed(
      agg,
      0,
      1000,
      (t) => {
        // Every 5th sampling frame is a wild glitch the quality layer zeroed.
        const isOutlier = t >= 300 && Math.round(t / DT_MS) % 5 === 0
        if (isOutlier) {
          outlierCount++
          return 140
        }
        return 60 + (rand() * 2 - 1) * 1.5
      },
      (t) => (t >= 300 && Math.round(t / DT_MS) % 5 === 0 ? q(0) : q(0.9))
    )
    expect(outlierCount).toBeGreaterThan(0)
    expect(agg.progress.phase).toBe('done')
    const outcome = agg.outcome
    expect(outcome).not.toBeNull()
    if (!outcome) return
    // Outcome ≈ true plateau, untouched by the 140° glitches.
    expect(outcome.valueDeg).toBeGreaterThan(58)
    expect(outcome.valueDeg).toBeLessThan(62)
    expect(outcome.stdDevDeg).toBeLessThan(2)
    expect(outcome.sampleCount).toBeGreaterThanOrEqual(SETTINGS.captureMinSamples)
    expect(outcome.confidence).toBeGreaterThan(0.4)
    expect(outcome.confidence).toBeLessThanOrEqual(1)
  })

  it('weighted median follows the heavier samples, not the raw middle', () => {
    const agg = createMeasurementAggregator({ ...SETTINGS, captureCountdownMs: 0 })
    agg.begin(0)
    // Five heavy samples at 60, five light stragglers at 80.
    let t = 10
    for (let i = 0; i < 5; i++, t += DT_MS) agg.push(60, q(1), t)
    for (let i = 0; i < 5; i++, t += DT_MS) agg.push(80, q(0.1), t)
    agg.push(null, q(0), 700)
    expect(agg.progress.phase).toBe('done')
    expect(agg.outcome?.valueDeg).toBe(60)
  })

  it('prefers paused samples when enough exist (end-range beats mid-swing)', () => {
    const agg = createMeasurementAggregator({ ...SETTINGS, captureCountdownMs: 0 })
    agg.begin(0)
    let t = 10
    // 12 mid-swing samples at 45° would dominate a naive median…
    for (let i = 0; i < 12; i++, t += DT_MS) agg.push(45, q(1, false), t)
    // …but 6 genuinely-paused samples at 60° carry the capture.
    for (let i = 0; i < 6; i++, t += DT_MS) agg.push(60, q(1, true), t)
    agg.push(null, q(0), 700)
    expect(agg.progress.phase).toBe('done')
    const outcome = agg.outcome
    expect(outcome?.valueDeg).toBe(60)
    expect(outcome?.sampleCount).toBe(6)
  })

  it('falls back to all accepted samples when the joint never pauses', () => {
    const agg = createMeasurementAggregator({ ...SETTINGS, captureCountdownMs: 0 })
    agg.begin(0)
    let t = 10
    for (let i = 0; i < 10; i++, t += DT_MS) agg.push(55, q(1, false), t)
    agg.push(null, q(0), 700)
    expect(agg.progress.phase).toBe('done')
    expect(agg.outcome?.valueDeg).toBe(55)
  })

  it('fails when fewer than captureMinSamples frames are accepted', () => {
    const agg = createMeasurementAggregator(SETTINGS)
    agg.begin(0)
    // Only a handful of usable frames in the whole window; everything else
    // is weight-0 (occluded / outlier / no angle).
    let usable = 0
    feed(
      agg,
      0,
      1000,
      () => 60,
      (t) => {
        const good = t >= 300 && t < 300 + 3 * DT_MS
        if (good) usable++
        return good ? q(1) : q(0)
      }
    )
    expect(usable).toBeGreaterThan(0)
    expect(usable).toBeLessThan(SETTINGS.captureMinSamples)
    expect(agg.progress.phase).toBe('failed')
    expect(agg.outcome).toBeNull()
  })

  it('higher spread lowers confidence, all else equal', () => {
    const run = (spreadDeg: number): number => {
      const agg = createMeasurementAggregator({ ...SETTINGS, captureCountdownMs: 0 })
      agg.begin(0)
      let t = 10
      for (let i = 0; i < 12; i++, t += DT_MS) {
        agg.push(60 + (i % 2 === 0 ? spreadDeg : -spreadDeg), q(1), t)
      }
      agg.push(null, q(0), 700)
      const outcome = agg.outcome
      expect(outcome).not.toBeNull()
      return outcome ? outcome.confidence : 0
    }
    expect(run(6)).toBeLessThan(run(0.5))
  })
})
