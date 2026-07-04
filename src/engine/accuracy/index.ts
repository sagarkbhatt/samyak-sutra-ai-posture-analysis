/* ============================================================
   Accuracy pipeline (WS1) — the processing layer between
   poseEngine.estimate() and every consumer (plan Part A):
     oneEuro.ts      — One-Euro landmark filter (LandmarkFilter)
     quality.ts      — segment sanity + visibility + velocity gate +
                       outlier weighting (QualityAssessor)
     aggregator.ts   — hold-to-measure weighted-median capture
                       (MeasurementAggregator)
   The factory signatures below are FROZEN (consumed by the capture loop).
   ============================================================ */
import type { LandmarkFilter, MeasurementAggregator, QualityAssessor } from '@shared/pipeline'
import type { AppSettings, MovementDef, Side } from '@shared/types'
import { makeLandmarkFilter } from './oneEuro'
import { makeQualityAssessor } from './quality'
import { makeMeasurementAggregator } from './aggregator'

/**
 * One-Euro filter over BOTH landmark streams (world for the angle math,
 * screen for the overlay). Uses settings.oneEuro; live-tunable via
 * setParams(). Stateful — create one per pose stream.
 */
export function createLandmarkFilter(settings: AppSettings): LandmarkFilter {
  return makeLandmarkFilter(settings)
}

/**
 * Per-frame quality assessor for the active movement+side: segment-length
 * sanity, measurement-landmark visibility, angular-velocity pause gating and
 * MAD outlier rejection, combined into an aggregation weight. Stateful —
 * create one per movement selection and reset() on change.
 */
export function createQualityAssessor(
  movement: MovementDef,
  side: Side | 'center',
  settings: AppSettings
): QualityAssessor {
  return makeQualityAssessor(movement, side, settings)
}

/**
 * Hold-to-measure capture: countdown → sampling window → weighted median of
 * quality-accepted (paused-preferred) samples, or 'failed' when starved.
 */
export function createMeasurementAggregator(settings: AppSettings): MeasurementAggregator {
  return makeMeasurementAggregator(settings)
}
