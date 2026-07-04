/* ============================================================
   Measure registry + derived skeleton (WS3) — PHASE 0 STUBS.

   WS3 replaces the stub bodies:
   - Named MeasureFns for V2 movements that aren't a vertex+two-rays triple
     (wrist deviation, rotations, hip extension, functional tests…). The
     capture loop resolves `MovementDef.measure` here and falls back to
     `primaryAngle` when the movement has no named measure.
   - Named ScanFns for multi-metric static posture scans (sagittal profile,
     frontal posture).
   - deriveSkeleton(): the derived neck / spine-midline / pelvis-center
     points (BlazePose has none), gated on source-landmark visibility.
   The exported names and signatures below are FROZEN.
   ============================================================ */
import type { DeriveSkeleton, DerivedSkeleton, MeasureFn, ScanFn } from '@shared/pipeline'

/** STUB registry. WS3 fills with the V2 catalogue's named measures. */
const MEASURES: Record<string, MeasureFn> = {}

/** STUB registry. WS3 fills with the posture-scan metric functions. */
const SCANS: Record<string, ScanFn> = {}

/** Resolve a named measure fn; undefined → caller uses primaryAngle. */
export const getMeasure = (name: string | undefined): MeasureFn | undefined =>
  name ? MEASURES[name] : undefined

/** Resolve a named posture-scan fn. */
export const getScan = (name: string | undefined): ScanFn | undefined =>
  name ? SCANS[name] : undefined

const EMPTY_DERIVED: DerivedSkeleton = {
  earMid: null,
  shoulderMid: null,
  neckBase: null,
  midTrunk: null,
  hipMid: null,
  segments: []
}

/** STUB. WS3 → mid-ear→mid-shoulder neck, shoulder→hip spine midline with
 *  mid-trunk point, pelvis center; each gated on landmark visibility. */
export const deriveSkeleton: DeriveSkeleton = (_pose, _minVisibility) => EMPTY_DERIVED
