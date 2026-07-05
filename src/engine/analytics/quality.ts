/* ============================================================
   Movement quality (Part D-analytics).
   - smoothness  : inverse normalised jerk of the captured angle stream,
                   mapped to 0..1 (1 = minimum-jerk-like, → 0 = tremorous).
   - consistency : 1 − coefficient of variation of per-rep excursions,
                   clamped to 0..1 (1 = every rep identical).
   Both return null when the capture holds too little data to judge.
   ============================================================ */
import type { FrameQuality } from '@shared/pipeline'

/** Movement-quality summary computed over a capture's angle samples. */
export interface QualityResult {
  /** 0..1 — inverse normalised jerk. */
  smoothness: number | null
  /** 0..1 — rep-to-rep consistency. */
  consistency: number | null
}

export interface QualitySample {
  angleDeg: number
  timestampMs: number
  quality: FrameQuality
}

/** Minimum samples for a third derivative + a stable normalisation. */
const MIN_SMOOTHNESS_SAMPLES = 8
/** Excursion (deg) below which the stream is treated as "no movement". */
const MIN_EXCURSION_DEG = 1
/**
 * Normalised-jerk reference: a sampled minimum-jerk-like half-cosine stroke
 * scores NJ ≈ 8, so NJ_REF = 20 maps clean clinical movement to ~0.7+ and
 * tremorous streams (NJ in the hundreds+) toward 0.
 */
const NJ_REF = 20

/** Rep segmentation hysteresis (deg) — matches the RepCounter default. */
const REP_HYSTERESIS_DEG = 8
/** Minimum peak-to-valley excursion (deg) for a swing to count as a rep. */
const REP_MIN_EXCURSION_DEG = 16

/** Keep finite-angle samples in strictly increasing time order. */
function cleanSamples(samples: QualitySample[]): QualitySample[] {
  const out: QualitySample[] = []
  for (const s of samples) {
    if (!Number.isFinite(s.angleDeg) || !Number.isFinite(s.timestampMs)) continue
    if (out.length > 0 && s.timestampMs <= out[out.length - 1].timestampMs) continue
    out.push(s)
  }
  return out
}

/**
 * Smoothness = 1 / (1 + NJ / NJ_REF), where NJ is the dimensionless
 * normalised jerk of the angle stream:
 *
 *   NJ = sqrt( (T^5 / (2·A²)) · Σ jerk_i² · Δt )
 *
 * with T = capture duration (s), A = angular excursion (deg) and jerk the
 * third finite difference of the angle. Amplitude/duration normalisation
 * makes slow-small and fast-large movements comparable; the reciprocal map
 * bounds the score to (0, 1].
 */
function computeSmoothness(samples: QualitySample[]): number | null {
  if (samples.length < MIN_SMOOTHNESS_SAMPLES) return null

  const t0 = samples[0].timestampMs
  const tN = samples[samples.length - 1].timestampMs
  const T = (tN - t0) / 1000
  if (T <= 0) return null

  const angles = samples.map((s) => s.angleDeg)
  const A = Math.max(...angles) - Math.min(...angles)
  if (A < MIN_EXCURSION_DEG) return null

  // Uniform-grid finite differences (capture loops sample at ~constant fps).
  const dt = T / (samples.length - 1)
  if (dt <= 0) return null
  const diff = (xs: number[]): number[] => {
    const d: number[] = []
    for (let i = 1; i < xs.length; i++) d.push((xs[i] - xs[i - 1]) / dt)
    return d
  }
  const jerk = diff(diff(diff(angles)))
  if (jerk.length === 0) return null

  const jerkSqIntegral = jerk.reduce((acc, j) => acc + j * j, 0) * dt
  const nj = Math.sqrt((Math.pow(T, 5) / (2 * A * A)) * jerkSqIntegral)
  if (!Number.isFinite(nj)) return null
  return 1 / (1 + nj / NJ_REF)
}

/**
 * Segment the stream into reps (peak/valley with hysteresis, mirroring
 * engine/pose RepCounter) and record each rep's excursion (peak − valley).
 */
function repExcursions(angles: number[]): number[] {
  const excursions: number[] = []
  let phase: 'idle' | 'rising' | 'falling' = 'idle'
  let valley = 0
  let peak = 0

  for (const deg of angles) {
    switch (phase) {
      case 'idle':
        valley = deg
        peak = deg
        phase = 'rising'
        break
      case 'rising':
        if (deg > peak) peak = deg
        if (deg < valley && peak - valley < REP_MIN_EXCURSION_DEG) valley = deg
        if (peak - valley >= REP_MIN_EXCURSION_DEG && deg <= peak - REP_HYSTERESIS_DEG) {
          phase = 'falling'
        }
        break
      case 'falling':
        if (deg > peak) {
          peak = deg
          phase = 'rising'
          break
        }
        if (deg <= valley + REP_HYSTERESIS_DEG) {
          excursions.push(peak - valley)
          valley = deg
          peak = deg
          phase = 'rising'
        }
        break
    }
  }
  return excursions
}

/** Consistency = 1 − CV of per-rep excursions; needs ≥ 2 completed reps. */
function computeConsistency(samples: QualitySample[]): number | null {
  const excursions = repExcursions(samples.map((s) => s.angleDeg))
  if (excursions.length < 2) return null
  const mean = excursions.reduce((a, b) => a + b, 0) / excursions.length
  if (mean <= 1e-6) return null
  const variance = excursions.reduce((acc, e) => acc + (e - mean) * (e - mean), 0) / excursions.length
  const cv = Math.sqrt(variance) / mean
  return Math.max(0, Math.min(1, 1 - cv))
}

/** Smoothness (inverse normalised jerk) + rep-to-rep consistency. */
export function computeQuality(samples: QualitySample[]): QualityResult {
  const clean = cleanSamples(samples)
  return {
    smoothness: computeSmoothness(clean),
    consistency: computeConsistency(clean)
  }
}
