/* ============================================================
   Capture → engine → analysis loop (Agent 5, §7 data flow, §8.8, §12).

   Per animation frame we:
     1. draw the cropped region of the source <video> into an offscreen
        canvas (never persisted — in-memory only, §12 privacy);
     2. run poseEngine.estimate(canvas, tsMs) → PoseResult;
     3. buildBodyFrame → primaryAngle → feed RomTracker;
     4. estimateView → gateReliability;
     5. assemble a FrameAnalysis and hand it to opts.onFrame.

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
import { createPoseEngine, buildBodyFrame, primaryAngle, RomTracker } from '@engine/pose'
import { estimateView, gateReliability } from '@engine/view'
import { THRESHOLDS } from '@shared/config/config'
import type { CaptureLoopHandle, CaptureLoopOptions } from '@shared/ui-contracts'
import type { FrameAnalysis } from '@shared/pipeline'
import type { CropRect, RomState } from '@shared/types'

/** ~15 FPS processing target (§12). Display rAF may run faster; we gate work. */
const TARGET_INTERVAL_MS = 1000 / 15

/** Neutral ROM state used before any angle has been observed / when unusable. */
const EMPTY_ROM: RomState = {
  currentDeg: 0,
  minDeg: 0,
  maxDeg: 0,
  excursionDeg: 0,
  reps: 0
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
    const pose = poseEngine.estimate(scratch, tsMs)

    const bodyFrame = buildBodyFrame(pose)
    const view = estimateView(pose, THRESHOLDS)

    const selection = opts.selection
    let activeAngleDeg: number | null = null
    let rom: RomState = tracker.state ?? EMPTY_ROM
    // With no active selection we still surface pose + view so the skeleton
    // draws; the gate is 'unusable' since there's nothing to measure yet.
    let gate: FrameAnalysis['gate'] = { usable: false, reliability: 'low' }

    if (selection) {
      const { movement, side } = selection
      gate = gateReliability(movement, view, movement.reliability, THRESHOLDS)

      // primaryAngle tolerates a null body frame (falls back internally).
      activeAngleDeg = primaryAngle(pose, bodyFrame, movement, side)

      // Accumulate ROM/reps whenever we have a valid angle. The view gate still
      // drives the grey-out and the reliability label (§8.6 honest confidence),
      // but it must not stop us measuring — otherwise min/max/reps never move
      // when the patient isn't in the ideal view.
      if (activeAngleDeg != null) {
        tracker.update(activeAngleDeg)
      }
      rom = tracker.state ?? EMPTY_ROM
    }

    const analysis: FrameAnalysis = {
      pose,
      bodyFrame,
      activeAngleDeg,
      planes: null,
      view,
      gate,
      rom
    }
    opts.onFrame(analysis)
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
    }
  }
}
