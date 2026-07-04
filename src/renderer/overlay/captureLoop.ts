/* ============================================================
   Capture → engine → analysis loop (Agent 5/WS5, §7 data flow, §8.8,
   §12, Plan Part A) — the V2 processing layer between
   poseEngine.estimate() and every consumer.

   Per processed frame we:
     1. draw the cropped region of the source <video> into an offscreen
        canvas (never persisted — in-memory only, §12 privacy);
     2. run poseEngine.estimate(canvas, tsMs) → raw PoseResult;
     3. LandmarkFilter.apply (One-Euro, WS1) → filtered PoseResult;
     4. buildBodyFrame → resolve the movement's measure (named MeasureFn
        via getMeasure, falling back to primaryAngle) → raw angle;
     5. applyCalibration (neutral-zero + camera geometry, WS2);
     6. QualityAssessor.assess (visibility / segment sanity / velocity,
        WS1) → FrameQuality; only frames with weight > 0 feed RomTracker;
     7. estimateView → gateReliability, downgraded one step when the
        segment-sanity check fails (depth-untrustworthy frame);
     8. deriveSkeleton (neck / spine midline / pelvis center, Part
        E-overlay) + evaluateCompensations + getScan for posture scans;
     9. assemble the full V2 FrameAnalysis (quality, capture, derived,
        compensation, scanMetrics) and hand it to opts.onFrame.

   Hold-to-measure (Part A step 2): beginCapture() arms the
   MeasurementAggregator (countdown → sampling window → weighted
   median). Every processed frame is pushed while armed; when the
   outcome lands we fire opts.onCapture(outcome, latestAnalysis) once
   and keep the 'done'/'failed' progress visible briefly so the HUD can
   flash confirmation.

   The quality assessor + aggregator are (re)created per loop instance —
   the loop restarts whenever the movement selection changes (App.tsx
   effect deps), so per-movement running medians never leak across
   selections. setCalibration/setSettings swap mid-loop WITHOUT a
   restart: the filter keeps its state (params swapped in place) and the
   assessor/idle aggregator are recreated against the new settings.

   Throttling / graceful degradation (§12, ≥15 FPS target):
     • We schedule on requestAnimationFrame but only *process* a frame
       once ~TARGET_INTERVAL_MS (66ms ≈ 15fps) has elapsed since the
       last processed frame — the display can run faster than we infer.
     • If a single estimate overruns its budget we simply skip the next
       due slot (a slow machine processes fewer frames rather than
       queueing work), so the UI thread stays responsive.
     • Effective processed FPS is measured and emitted ~1/sec via onFps.

   NEVER writes a frame to disk or the network.
   ============================================================ */
import {
  createPoseEngine,
  buildBodyFrame,
  primaryAngle,
  RomTracker,
  getMeasure,
  getScan,
  deriveSkeleton
} from '@engine/pose'
import { estimateView, gateReliability } from '@engine/view'
import {
  createLandmarkFilter,
  createQualityAssessor,
  createMeasurementAggregator
} from '@engine/accuracy'
import { applyCalibration } from '@engine/calibration'
import { evaluateCompensations } from '@engine/analytics'
import { THRESHOLDS, compensationsFor } from '@shared/config/config'
import type { CaptureLoopHandle, CaptureLoopOptions } from '@shared/ui-contracts'
import type {
  CaptureOutcome,
  CaptureProgress,
  FrameAnalysis,
  FrameQuality,
  MeasurementAggregator,
  QualityAssessor
} from '@shared/pipeline'
import type {
  AppSettings,
  CalibrationState,
  CropRect,
  Reliability,
  ReliabilityGate,
  RomState
} from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/types'

/** ~15 FPS processing target (§12). Display rAF may run faster; we gate work. */
const TARGET_INTERVAL_MS = 1000 / 15

/** How long a finished ('done'/'failed') capture stays on the HUD as a flash. */
const CAPTURE_FLASH_MS = 1200

/** Neutral ROM state used before any angle has been observed / when unusable. */
const EMPTY_ROM: RomState = {
  currentDeg: 0,
  minDeg: 0,
  maxDeg: 0,
  excursionDeg: 0,
  reps: 0
}

/** One-step reliability downgrade applied when segment sanity fails (§8.6). */
const DOWNGRADE: Record<Reliability, Reliability> = {
  high: 'medium',
  medium: 'low',
  low: 'coarse',
  coarse: 'coarse'
}

/**
 * FrameAnalysis extended with the most recent completed capture outcome.
 * Purely additive (never narrows the frozen contract): consumers that only
 * know FrameAnalysis are unaffected; the readouts use `lastCaptureOf` to
 * surface the last capture's confidence (§8.6 honest confidence).
 */
export interface FrameAnalysisV2 extends FrameAnalysis {
  lastCapture?: CaptureOutcome | null
}

/** Safe accessor for the additive lastCapture field on any FrameAnalysis. */
export function lastCaptureOf(analysis: FrameAnalysis | null): CaptureOutcome | null {
  if (analysis == null) return null
  return (analysis as FrameAnalysisV2).lastCapture ?? null
}

/**
 * Resolve the effective crop rectangle. When `crop` is null we analyse the
 * full intrinsic video frame.
 */
function resolveCrop(video: HTMLVideoElement, crop: CropRect | null): CropRect {
  if (crop && crop.width > 0 && crop.height > 0) return crop
  return { x: 0, y: 0, width: video.videoWidth, height: video.videoHeight }
}

export function startCaptureLoop(opts: CaptureLoopOptions): CaptureLoopHandle {
  const poseEngine = createPoseEngine()
  const tracker = new RomTracker()

  /* ---- V2 accuracy/calibration state (swappable without a restart) ---- */
  let settings: AppSettings = opts.settings ?? DEFAULT_SETTINGS
  let calibration: CalibrationState | null = opts.calibration ?? null

  const filter = createLandmarkFilter(settings)

  // The selection is fixed for the lifetime of one loop instance (the shell
  // restarts the loop when it changes — verified: App.tsx's effect lists
  // `selection` in its deps), so the assessor / aggregator / compensation
  // rules created here ARE recreated on every selection change.
  const selection = opts.selection
  let assessor: QualityAssessor | null = selection
    ? createQualityAssessor(selection.movement, selection.side, settings)
    : null
  let aggregator: MeasurementAggregator = createMeasurementAggregator(settings)
  const compRules = selection ? compensationsFor(selection.movement.id) : []

  // Hold-to-measure bookkeeping.
  let captureActive = false
  let lastProgress: CaptureProgress | null = null
  let flashUntilMs = 0
  let lastOutcome: CaptureOutcome | null = null

  // Offscreen scratch canvas — the cropped region is drawn here each frame,
  // handed to the engine, and overwritten next frame. It is never read back
  // to a blob/dataURL, saved, or transmitted (§12 privacy).
  const scratch = document.createElement('canvas')
  const ctx = scratch.getContext('2d', { willReadFrequently: true })

  let rafId = 0
  let stopped = false
  let ready = false

  // Throttle bookkeeping.
  let lastProcessedMs = 0
  let inFlight = false

  // FPS bookkeeping (emit ~1/sec).
  let fpsWindowStartMs = 0
  let processedInWindow = 0

  const emitFps = (nowMs: number): void => {
    if (!opts.onFps) return
    if (fpsWindowStartMs === 0) {
      fpsWindowStartMs = nowMs
      return
    }
    const elapsed = nowMs - fpsWindowStartMs
    if (elapsed >= 1000) {
      opts.onFps((processedInWindow * 1000) / elapsed)
      fpsWindowStartMs = nowMs
      processedInWindow = 0
    }
  }

  const processFrame = (video: HTMLVideoElement): void => {
    const crop = resolveCrop(video, opts.crop)
    if (crop.width <= 0 || crop.height <= 0 || !ctx) return

    // Size the scratch canvas to the crop (avoid needless reallocation).
    if (scratch.width !== crop.width) scratch.width = crop.width
    if (scratch.height !== crop.height) scratch.height = crop.height

    // Blit only the cropped region of the current video frame.
    ctx.drawImage(
      video,
      crop.x, crop.y, crop.width, crop.height,
      0, 0, crop.width, crop.height
    )

    const tsMs = performance.now()

    // 2–3. Estimate, then One-Euro filter the landmark streams (jitter
    // removal without lag on fast motion — Part A step 1).
    const rawPose = poseEngine.estimate(scratch, tsMs)
    const pose = filter.apply(rawPose)

    const bodyFrame = buildBodyFrame(pose)
    const view = estimateView(pose, THRESHOLDS)

    // Derived neck / spine-midline / pelvis points draw whenever a pose
    // exists — the skeleton (raw + derived) must not require a selection.
    const derived = deriveSkeleton(pose, THRESHOLDS.minVisibility)

    let activeAngleDeg: number | null = null
    let rom: RomState = tracker.state ?? EMPTY_ROM
    let quality: FrameQuality | null = null
    let compensation: Record<string, number> | null = null
    let scanMetrics: Record<string, number> | null = null
    let outcomeToFire: CaptureOutcome | null = null
    // With no active selection we still surface pose + view so the skeleton
    // draws; the gate is 'unusable' since there's nothing to measure yet.
    let gate: ReliabilityGate = { usable: false, reliability: 'low' }

    if (selection) {
      const { movement, side } = selection

      // 4. Resolve the movement's measure: a named MeasureFn from the WS3
      //    registry when declared, else the default vertex+two-rays angle.
      const measureFn = getMeasure(movement.measure)
      const rawAngle = measureFn
        ? measureFn(pose, bodyFrame, side)
        : primaryAngle(pose, bodyFrame, movement, side)

      // 5. Neutral-zero + camera-geometry correction (WS2). The offset is
      //    constant per movement, so downstream velocity/quality assessment
      //    of the calibrated stream is unaffected.
      activeAngleDeg =
        rawAngle != null ? applyCalibration(rawAngle, movement, calibration) : null

      // 6. Per-frame quality verdict (visibility / segment sanity / velocity).
      quality = assessor ? assessor.assess(pose, activeAngleDeg, tsMs) : null

      // Accumulate ROM/reps only from frames the quality layer accepts
      // (weight > 0) — rejected, depth-untrustworthy frames must not move
      // min/max. The view gate still drives the grey-out and the reliability
      // label (§8.6 honest confidence), but it must not stop us measuring —
      // otherwise min/max/reps never move outside the ideal view.
      if (activeAngleDeg != null && (quality == null || quality.weight > 0)) {
        tracker.update(activeAngleDeg)
      }
      rom = tracker.state ?? EMPTY_ROM

      // 7. Reliability gate, downgraded one step when segment sanity fails
      //    (limb lengths deviating from the running median ⇒ bad depth).
      gate = gateReliability(movement, view, movement.reliability, THRESHOLDS)
      if (quality && !quality.segmentSanityOk) {
        gate = { ...gate, reliability: DOWNGRADE[gate.reliability] }
      }

      // 8a. Compensation metrics for this movement's configured rules.
      if (compRules.length > 0) {
        compensation = evaluateCompensations(pose, bodyFrame, compRules, side)
      }

      // 8b. Multi-metric static posture scans resolve their named ScanFn.
      if (movement.kind === 'posture') {
        const scanFn = getScan(movement.measure)
        scanMetrics = scanFn ? scanFn(pose, bodyFrame) : null
      }

      // 9. Hold-to-measure: drive the aggregator's phase machine every
      //    processed frame while armed. `quality` is always non-null here —
      //    an assessor exists whenever a selection does, and captures can
      //    only be armed with a selection.
      if (captureActive && quality) {
        lastProgress = aggregator.push(activeAngleDeg, quality, tsMs)
        if (lastProgress.phase === 'done' || lastProgress.phase === 'failed') {
          captureActive = false
          flashUntilMs = tsMs + CAPTURE_FLASH_MS
          if (lastProgress.phase === 'done' && aggregator.outcome) {
            outcomeToFire = aggregator.outcome
            lastOutcome = aggregator.outcome
          }
        }
      }
    }

    // Live capture state for the HUD: full progress while armed, then a brief
    // 'done'/'failed' confirmation flash, then null.
    const capture: CaptureProgress | null = captureActive
      ? lastProgress
      : lastProgress && tsMs < flashUntilMs
        ? lastProgress
        : null

    const analysis: FrameAnalysisV2 = {
      pose,
      bodyFrame,
      activeAngleDeg,
      planes: null,
      view,
      gate,
      rom,
      quality,
      capture,
      derived,
      compensation,
      scanMetrics,
      lastCapture: lastOutcome
    }
    opts.onFrame(analysis)

    // Fire onCapture AFTER onFrame so consumers see the finished frame first
    // and the callback receives the exact analysis the outcome landed on.
    if (outcomeToFire && opts.onCapture) {
      opts.onCapture(outcomeToFire, analysis)
    }
  }

  const tick = (): void => {
    if (stopped) return
    rafId = requestAnimationFrame(tick)

    const now = performance.now()
    emitFps(now)

    // Not initialised yet, or a previous estimate still running → skip.
    if (!ready || inFlight) return

    // Throttle to the target interval; the display can tick faster than we infer.
    if (now - lastProcessedMs < TARGET_INTERVAL_MS) return

    const video = opts.video
    // Guard against a not-yet-playing / zero-sized video (degrade gracefully).
    if (!video || video.readyState < 2 || video.videoWidth === 0) return

    inFlight = true
    try {
      processFrame(video)
      processedInWindow += 1
      lastProcessedMs = performance.now()
    } catch {
      // A transient engine/draw failure must not kill the loop; skip this frame.
    } finally {
      inFlight = false
    }
  }

  // Init the engine, then start pumping. rAF is scheduled immediately so the
  // loop is live (and stoppable) even while the model loads.
  console.info('[captureLoop] initialising pose engine with model:', opts.modelPath)
  poseEngine
    .init(opts.modelPath)
    .then(() => {
      ready = true
      console.info('[captureLoop] pose engine ready — analysing frames')
    })
    .catch((err) => {
      // Model/WASM failed to load: leave `ready` false so we never call estimate
      // on an uninitialised engine. Surface it — a silent failure looks exactly
      // like "nothing detected".
      ready = false
      console.error(
        '[captureLoop] pose engine failed to initialise. No skeleton will render.',
        '\n  model:',
        opts.modelPath,
        '\n  error:',
        err
      )
    })

  rafId = requestAnimationFrame(tick)

  return {
    stop(): void {
      if (stopped) return
      stopped = true
      cancelAnimationFrame(rafId)
      try {
        poseEngine.close()
      } catch {
        /* engine already closed / never initialised — ignore */
      }
    },
    resetRom(): void {
      tracker.reset()
      // A ROM reset means "new measurement run" — clear the quality layer's
      // per-movement history alongside min/max/reps.
      assessor?.reset()
    },

    /* ---- V2 handle surface ---- */

    /** Arm a hold-to-measure capture (countdown → sample → onCapture). */
    beginCapture(): void {
      // A capture needs a movement to measure; silently ignore otherwise
      // (the CaptureControl button is disabled in that state anyway). An
      // already-armed capture is left alone — cancel first to re-arm.
      if (!selection || captureActive) return
      lastProgress = null
      flashUntilMs = 0
      lastOutcome = null
      captureActive = true
      aggregator.begin(performance.now())
    },

    cancelCapture(): void {
      aggregator.cancel()
      captureActive = false
      lastProgress = null
      flashUntilMs = 0
    },

    /** Swap calibration mid-loop (after the wizard finishes) — no restart. */
    setCalibration(cal: CalibrationState | null): void {
      calibration = cal
    },

    /** Apply new accuracy settings without restarting the loop. */
    setSettings(next: AppSettings): void {
      settings = next
      // The filter keeps its per-landmark state; only the params swap.
      filter.setParams(next.oneEuro)
      // The assessor owns running medians tuned by settings → recreate.
      if (selection) {
        assessor = createQualityAssessor(selection.movement, selection.side, settings)
      }
      // Recreate the aggregator with the new windows unless a capture is
      // mid-flight (never yank the phase machine out from under the doctor).
      if (!captureActive) {
        aggregator = createMeasurementAggregator(settings)
      }
    }
  }
}
