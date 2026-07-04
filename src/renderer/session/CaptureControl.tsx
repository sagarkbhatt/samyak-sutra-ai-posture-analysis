/* ============================================================
   CaptureControl (WS5, Plan Part C.1) — the explicit "Capture
   observation" control + live hold-to-measure feedback.

   Implements CaptureControlProps (ui-contracts, frozen):
     • a big, explicit primary button that arms the hold-to-measure
       aggregator (onBeginCapture). Disabled unless a session is
       running, a movement is selected AND the reliability gate says
       the current view can support the reading (§8.6 — we never let
       the doctor log an unsupported number);
     • live phase feedback while a capture runs: countdown seconds,
       then "Hold steady" with a sample-fill bar, then a captured /
       failed confirmation (mirrors the on-canvas HUD);
     • a Cancel button whenever a capture is armed (onCancelCapture).

   Self-contained against the frozen props; wired in at integration.
   ============================================================ */
import React from 'react'
import type { CaptureControlProps } from '../../shared/ui-contracts'
import './CaptureControl.css'

export function CaptureControl(props: CaptureControlProps): React.ReactElement {
  const { analysis, selection, sessionRunning, onBeginCapture, onCancelCapture } = props

  const capture = analysis?.capture ?? null
  const phase = capture?.phase ?? 'idle'
  const capturing = phase === 'countdown' || phase === 'sampling'

  const usable = analysis?.gate.usable ?? false
  const canCapture = sessionRunning && selection != null && usable && !capturing

  // The one reason the button is disabled, surfaced as a hint (not a nudge
  // duplicate — the HUD already shows gate.nudge; this explains the control).
  let hint: string | null = null
  if (!sessionRunning) hint = 'Start a session to capture observations.'
  else if (!selection) hint = 'Select a movement to capture.'
  else if (!usable && !capturing) hint = 'Reading not reliable in this view yet.'

  const samplePct =
    capture && capture.samplesTarget > 0
      ? Math.min(100, Math.round((capture.samplesCollected / capture.samplesTarget) * 100))
      : 0

  return (
    <div className="ss-capture" role="group" aria-label="Capture observation">
      {capturing ? (
        <>
          {/* Live phase feedback while the aggregator runs */}
          <div className="ss-capture-live" data-phase={phase}>
            {phase === 'countdown' ? (
              <>
                <span className="ss-capture-count mono">
                  {Math.max(1, Math.ceil((capture?.remainingMs ?? 0) / 1000))}
                </span>
                <span className="ss-capture-cue">Get into position…</span>
              </>
            ) : (
              <>
                <span className="ss-capture-cue ss-capture-cue-strong">Hold steady</span>
                <div
                  className="ss-capture-bar"
                  role="progressbar"
                  aria-valuenow={samplePct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="ss-capture-bar-fill" style={{ width: `${samplePct}%` }} />
                </div>
                <span className="ss-capture-samples mono">
                  {capture?.samplesCollected ?? 0}/{capture?.samplesTarget ?? 0}
                </span>
              </>
            )}
          </div>
          <button className="btn btn-ghost" onClick={onCancelCapture}>
            Cancel
          </button>
        </>
      ) : (
        <>
          <button
            className="btn btn-primary ss-capture-btn"
            onClick={onBeginCapture}
            disabled={!canCapture}
          >
            Capture observation
          </button>
          {phase === 'done' ? (
            <span className="ss-capture-flash ss-capture-flash-ok">Captured ✓</span>
          ) : phase === 'failed' ? (
            <span className="ss-capture-flash ss-capture-flash-fail">
              Capture failed — try again
            </span>
          ) : hint ? (
            <span className="ss-capture-hint">{hint}</span>
          ) : (
            <span className="ss-capture-hint">
              Patient holds end-range; the median of the steadiest frames is logged.
            </span>
          )}
        </>
      )}
    </div>
  )
}
