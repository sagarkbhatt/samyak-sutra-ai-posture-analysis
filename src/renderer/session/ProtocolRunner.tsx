/* ============================================================
   ProtocolRunner (WS5, Plan Part C.3) — guided assessment batteries.

   Implements ProtocolRunnerProps (ui-contracts, frozen):
     • idle: a protocol picker (label + description + step count) and
       a Start button (onStart);
     • running: the current step's movement + side — a 'both' step
       shows which half of the bilateral pair (left, then right) is
       pending — with the movement's scripted positioning instruction,
       progress ("Step k of n") and Advance / Stop actions;
     • done: a completion state with a Finish action (onStop).

   The runner only reports intent (start/advance/stop); the store owns
   the ProtocolRun state and integration maps the current step to the
   ActiveSelection driving the capture loop.
   ============================================================ */
import React, { useState } from 'react'
import type { Protocol, ProtocolStep } from '../../shared/types'
import type { ProtocolRunnerProps } from '../../shared/ui-contracts'
import { getMovement } from '../../shared/config/config'
import './ProtocolRunner.css'

/** Human label for a protocol step's movement (falls back to the raw id). */
function movementLabel(step: ProtocolStep): string {
  const def = getMovement(step.movementId)
  return def ? def.label : step.movementId
}

/** Scripted positioning instruction for the step's movement (§9.3). */
function movementInstruction(step: ProtocolStep): string | null {
  return getMovement(step.movementId)?.instruction ?? null
}

function sideText(pendingSide: 'left' | 'right' | 'bilateral' | 'center' | null): string {
  if (pendingSide === 'left') return 'Left side'
  if (pendingSide === 'right') return 'Right side'
  if (pendingSide === 'bilateral') return 'Bilateral'
  return ''
}

export function ProtocolRunner(props: ProtocolRunnerProps): React.ReactElement {
  const { protocols, run, onStart, onAdvance, onStop } = props
  const [pickedId, setPickedId] = useState<string>(protocols[0]?.id ?? '')

  /* ---- Idle: pick a battery and start ---- */
  if (run == null) {
    const picked: Protocol | undefined =
      protocols.find((p) => p.id === pickedId) ?? protocols[0]
    return (
      <section className="ss-proto" aria-label="Assessment protocols">
        <h2 className="ss-proto-title">Protocol</h2>
        {protocols.length === 0 ? (
          <p className="ss-proto-empty">No protocols configured.</p>
        ) : (
          <>
            <select
              className="ss-proto-select"
              aria-label="Choose a protocol"
              value={picked?.id ?? ''}
              onChange={(e) => setPickedId(e.currentTarget.value)}
            >
              {protocols.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.steps.length} steps)
                </option>
              ))}
            </select>
            {picked ? <p className="ss-proto-desc">{picked.description}</p> : null}
            <button
              className="btn btn-primary ss-proto-start"
              onClick={() => picked && onStart(picked)}
              disabled={!picked}
            >
              Start protocol
            </button>
          </>
        )}
      </section>
    )
  }

  const total = run.protocol.steps.length

  /* ---- Done: every step (incl. both halves of bilateral steps) measured ---- */
  if (run.done) {
    return (
      <section className="ss-proto" aria-label="Assessment protocols">
        <h2 className="ss-proto-title">Protocol</h2>
        <div className="ss-proto-done">
          <span className="ss-proto-done-mark" aria-hidden>
            ✓
          </span>
          <div>
            <p className="ss-proto-done-label">{run.protocol.label} complete</p>
            <p className="ss-proto-desc">All {total} steps measured.</p>
          </div>
        </div>
        <button className="btn btn-ghost" onClick={onStop}>
          Finish
        </button>
      </section>
    )
  }

  /* ---- Running: current step guidance + advance/stop ---- */
  const step = run.protocol.steps[run.stepIndex]
  const instruction = step ? movementInstruction(step) : null
  const side = sideText(run.pendingSide)

  return (
    <section className="ss-proto" aria-label="Assessment protocols">
      <header className="ss-proto-head">
        <h2 className="ss-proto-title">{run.protocol.label}</h2>
        <span className="ss-proto-progress mono">
          Step {run.stepIndex + 1} of {total}
        </span>
      </header>

      {step ? (
        <div className="ss-proto-step">
          <span className="ss-proto-step-movement">{movementLabel(step)}</span>
          {side ? (
            <span
              className={`ss-proto-step-side${step.side === 'both' ? ' ss-proto-step-side-both' : ''}`}
            >
              {side}
              {step.side === 'both' ? ' (bilateral — auto-paired)' : ''}
            </span>
          ) : null}
          {instruction ? <p className="ss-proto-instruction">{instruction}</p> : null}
        </div>
      ) : null}

      <div className="ss-proto-actions">
        <button className="btn btn-primary" onClick={onAdvance}>
          Measured — next
        </button>
        <button className="btn btn-ghost" onClick={onStop}>
          Stop
        </button>
      </div>
    </section>
  )
}
