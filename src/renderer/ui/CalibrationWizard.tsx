/* ============================================================
   CalibrationWizard (Part B) — step-through modal:
     1 intro     — explain + position the patient
     2 neutral   — ~3 s still hold; accumulate live analysis frames
                   → captureNeutral + estimateScale + estimateCameraGeometry
     3 side      — OPTIONAL side-reference hold → buildMultiViewReference
     4 review    — what was captured + confidences → onDone(state)
   Skip path (honest copy): onDone(null) = uncalibrated, reduced accuracy.
   Self-contained against CalibrationWizardProps; the live `analysis`
   frames are pushed in by App while the wizard is open.
   ============================================================ */
import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  CameraGeometry,
  MultiViewReference,
  NeutralCapture,
  PoseResult,
  ScaleEstimate
} from '@shared/types'
import type { CalibrationWizardProps } from '@shared/ui-contracts'
import {
  buildMultiViewReference,
  captureNeutral,
  emptyCalibration,
  estimateCameraGeometry,
  estimateScale
} from '@engine/calibration'
import './CalibrationWizard.css'

type WizardStep = 'intro' | 'neutral' | 'side' | 'review'

/** Hold long enough for a stable median; bail out honestly if frames dry up. */
const HOLD_MS = 3000
const MIN_FRAMES = 12
const TIMEOUT_MS = 10000

function pct(confidence: number): string {
  return `${Math.round(confidence * 100)}%`
}

/** Representative single frame of a hold (median-position frame). */
function middleFrame(frames: PoseResult[]): PoseResult | null {
  return frames.length > 0 ? frames[Math.floor(frames.length / 2)] : null
}

export function CalibrationWizard({
  analysis,
  initial,
  onDone,
  onCancel
}: CalibrationWizardProps): JSX.Element {
  const [step, setStep] = useState<WizardStep>('intro')
  const [capturing, setCapturing] = useState(false)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [captureError, setCaptureError] = useState<string | null>(null)

  // Captured artefacts (step 2 + 3 results shown on the review step).
  const [neutral, setNeutral] = useState<NeutralCapture | null>(null)
  const [scale, setScale] = useState<ScaleEstimate | null>(null)
  const [camera, setCamera] = useState<CameraGeometry | null>(null)
  const [reference, setReference] = useState<MultiViewReference | null>(null)

  const framesRef = useRef<PoseResult[]>([])
  const startedAtRef = useRef(0)
  const frontPoseRef = useRef<PoseResult | null>(null)

  const poseVisible = analysis?.pose.present === true

  /* ---- Frame accumulation: every live frame with a pose counts ---- */
  useEffect(() => {
    if (!capturing || !analysis) return
    if (analysis.pose.present) framesRef.current.push(analysis.pose)
  }, [capturing, analysis])

  const beginCapture = useCallback(() => {
    framesRef.current = []
    startedAtRef.current = Date.now()
    setElapsedMs(0)
    setCaptureError(null)
    setCapturing(true)
  }, [])

  /** Complete the current hold with the accumulated frames. */
  const finishCapture = useCallback(
    (frames: PoseResult[]) => {
      if (step === 'neutral') {
        setNeutral(captureNeutral(frames))
        setScale(estimateScale(frames))
        setCamera(estimateCameraGeometry(frames))
        frontPoseRef.current = middleFrame(frames)
        setStep('side')
      } else if (step === 'side') {
        setReference(buildMultiViewReference(frontPoseRef.current, middleFrame(frames)))
        setStep('review')
      }
    },
    [step]
  )

  /* ---- Hold timer: progress + completion / timeout ---- */
  useEffect(() => {
    if (!capturing) return
    const id = window.setInterval(() => {
      const elapsed = Date.now() - startedAtRef.current
      setElapsedMs(elapsed)
      const frames = framesRef.current
      if (elapsed >= HOLD_MS && frames.length >= MIN_FRAMES) {
        setCapturing(false)
        finishCapture(frames)
      } else if (elapsed >= TIMEOUT_MS) {
        setCapturing(false)
        setCaptureError(
          'Not enough usable frames — make sure the patient is fully in frame and well lit, then retry.'
        )
      }
    }, 100)
    return () => window.clearInterval(id)
  }, [capturing, finishCapture])

  const skipSideStep = useCallback(() => {
    setReference(buildMultiViewReference(frontPoseRef.current, null))
    setStep('review')
  }, [])

  const restart = useCallback(() => {
    setCapturing(false)
    setCaptureError(null)
    setNeutral(null)
    setScale(null)
    setCamera(null)
    setReference(null)
    frontPoseRef.current = null
    setStep('intro')
  }, [])

  const finish = useCallback(() => {
    onDone({
      ...emptyCalibration(),
      neutral,
      scale,
      camera,
      reference: reference ?? buildMultiViewReference(frontPoseRef.current, null),
      calibrated: neutral != null
    })
  }, [onDone, neutral, scale, camera, reference])

  /* ---- Shared hold-progress UI (steps 2 & 3 while capturing) ---- */
  const holdProgress = (
    <div className="cw-hold" aria-live="polite">
      <div
        className="cw-progress"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round((elapsedMs / HOLD_MS) * 100))}
      >
        <div
          className="cw-progress-fill"
          style={{ width: `${Math.min(100, (elapsedMs / HOLD_MS) * 100)}%` }}
        />
      </div>
      <p className="cw-hold-meta mono">
        {framesRef.current.length} frames · {(Math.min(elapsedMs, HOLD_MS) / 1000).toFixed(1)} /{' '}
        {(HOLD_MS / 1000).toFixed(0)} s
      </p>
      {!poseVisible && (
        <p className="cw-warn">No patient detected — check the crop and lighting.</p>
      )}
    </div>
  )

  let body: JSX.Element
  if (step === 'intro') {
    body = (
      <>
        <h2 className="cw-title">Calibrate this session</h2>
        <p className="cw-text">
          A 3-second neutral capture measures ROM from <strong>this patient&rsquo;s</strong> own
          neutral posture instead of a geometric zero — the single biggest accuracy win. It also
          estimates body scale and camera angle automatically. No extra hardware, no
          measurements to type.
        </p>
        <div className="cw-instruction">
          <span className="cw-instruction-title">Position the patient</span>
          <p className="cw-text">
            Facing the camera, whole body in frame, arms relaxed at the sides, looking straight
            ahead, standing naturally still.
          </p>
        </div>
        <p className={poseVisible ? 'cw-ok' : 'cw-warn'}>
          {poseVisible ? 'Patient detected — ready to capture.' : 'Waiting for a patient in frame…'}
        </p>
        {initial?.calibrated && (
          <p className="cw-note">This session already has a calibration — capturing again replaces it.</p>
        )}
        <div className="cw-actions">
          <button className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <div className="cw-actions-right">
            <button className="btn btn-ghost" onClick={() => onDone(null)}>
              Skip — reduced accuracy
            </button>
            <button className="btn btn-primary" onClick={() => setStep('neutral')}>
              Start calibration
            </button>
          </div>
        </div>
        <p className="cw-skip-warning">
          Skipping means measurements are <strong>uncalibrated</strong>: ROM is taken from a
          geometric zero rather than the patient&rsquo;s neutral, so readings can be off by the
          patient&rsquo;s resting posture. The session will carry a &ldquo;reduced accuracy&rdquo;
          warning.
        </p>
      </>
    )
  } else if (step === 'neutral') {
    body = (
      <>
        <h2 className="cw-title">Step 2 · Neutral capture</h2>
        <p className="cw-text">
          Ask the patient to stand still in their relaxed, natural posture and hold for three
          seconds.
        </p>
        {capturing ? (
          holdProgress
        ) : (
          <>
            {captureError && <p className="cw-error">{captureError}</p>}
            <p className={poseVisible ? 'cw-ok' : 'cw-warn'}>
              {poseVisible
                ? 'Patient detected — capture when they are still.'
                : 'Waiting for a patient in frame…'}
            </p>
          </>
        )}
        <div className="cw-actions">
          <button className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <div className="cw-actions-right">
            {!capturing && (
              <button className="btn btn-primary" onClick={beginCapture}>
                {captureError ? 'Retry capture' : 'Capture neutral (3 s)'}
              </button>
            )}
            {capturing && (
              <button className="btn btn-ghost" onClick={() => setCapturing(false)}>
                Stop
              </button>
            )}
          </div>
        </div>
      </>
    )
  } else if (step === 'side') {
    body = (
      <>
        <h2 className="cw-title">Step 3 · Side reference (optional)</h2>
        <p className="cw-text">
          Ask the patient to turn <strong>side-on</strong> to the camera and hold still for three
          seconds. This personalises the body frame and auto-detects which side faces the camera
          for side-view movements. You can skip it and calibration still applies.
        </p>
        {capturing ? (
          holdProgress
        ) : (
          captureError && <p className="cw-error">{captureError}</p>
        )}
        <div className="cw-actions">
          <button className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <div className="cw-actions-right">
            {!capturing && (
              <>
                <button className="btn btn-ghost" onClick={skipSideStep}>
                  Skip this step
                </button>
                <button className="btn btn-primary" onClick={beginCapture}>
                  {captureError ? 'Retry capture' : 'Capture side reference (3 s)'}
                </button>
              </>
            )}
            {capturing && (
              <button className="btn btn-ghost" onClick={() => setCapturing(false)}>
                Stop
              </button>
            )}
          </div>
        </div>
      </>
    )
  } else {
    const rows: { label: string; value: string; ok: boolean }[] = [
      {
        label: 'Neutral zero',
        value: neutral
          ? `Captured — confidence ${pct(neutral.confidence)}`
          : 'Not captured — measurements fall back to geometric zero',
        ok: neutral != null
      },
      {
        label: 'Body scale',
        value: scale
          ? scale.method === 'anthropometric'
            ? `Anthropometric${scale.biacromialM != null ? ` (shoulder width ${(scale.biacromialM * 100).toFixed(0)} cm)` : ''} — confidence ${pct(scale.confidence)}`
            : 'Default scale (anthropometric estimate unavailable)'
          : 'Not estimated',
        ok: scale != null && scale.method === 'anthropometric'
      },
      {
        label: 'Camera geometry',
        value: camera
          ? `Tilt ${camera.tiltDeg.toFixed(0)}°, height ${(camera.heightRatio * 100).toFixed(0)}% of patient — confidence ${pct(camera.confidence)}`
          : 'Not estimated — no perspective correction',
        ok: camera != null
      },
      {
        label: 'Side reference',
        value: reference?.side
          ? `Captured${
              reference.dominantSide
                ? ` — ${reference.dominantSide} side faces the camera`
                : ' — facing side undetermined'
            }`
          : 'Skipped',
        ok: reference?.side != null
      }
    ]
    body = (
      <>
        <h2 className="cw-title">Step 4 · Review</h2>
        <ul className="cw-review" aria-label="Calibration results">
          {rows.map((r) => (
            <li key={r.label} className="cw-review-row">
              <span className={`cw-review-dot ${r.ok ? 'is-ok' : 'is-miss'}`} aria-hidden />
              <span className="cw-review-label">{r.label}</span>
              <span className="cw-review-value">{r.value}</span>
            </li>
          ))}
        </ul>
        {neutral == null && (
          <p className="cw-skip-warning">
            Neutral capture is missing, so this session counts as{' '}
            <strong>uncalibrated — reduced accuracy</strong>. You can restart the wizard to try
            again.
          </p>
        )}
        <div className="cw-actions">
          <button className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <div className="cw-actions-right">
            <button className="btn btn-ghost" onClick={restart}>
              Restart
            </button>
            <button className="btn btn-primary" onClick={finish}>
              {neutral != null ? 'Use calibration' : 'Continue uncalibrated'}
            </button>
          </div>
        </div>
      </>
    )
  }

  const stepIndex = { intro: 1, neutral: 2, side: 3, review: 4 }[step]
  return (
    <div className="cw-root" role="dialog" aria-modal="true" aria-label="Calibration wizard">
      <div className="cw-card">
        <div className="cw-steps mono" aria-label={`Step ${stepIndex} of 4`}>
          {[1, 2, 3, 4].map((n) => (
            <span key={n} className={`cw-step-dot${n === stepIndex ? ' is-active' : ''}${n < stepIndex ? ' is-done' : ''}`} />
          ))}
          <span className="cw-steps-label">Step {stepIndex} / 4</span>
        </div>
        {body}
      </div>
    </div>
  )
}
