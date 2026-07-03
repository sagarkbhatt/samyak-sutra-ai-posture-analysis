/* SessionControls — Start / End (amber CTA) + Pause / Resume and a
   running MM:SS timer. Drives the session via a SessionApi (from the
   session store) passed in as a prop. Emits the elapsed seconds up so
   App can feed LiveReadouts.sessionTimerSec (§8.1, §14). */
import { useEffect, useRef, useState } from 'react'
import type { SessionApi } from '@shared/ui-contracts'
import './SessionControls.css'

export interface SessionControlsProps {
  session: SessionApi
  /** Disable Start until a movement is selected (§8.4). */
  canStart: boolean
  /** Bubble elapsed seconds so LiveReadouts/overlay can show the timer. */
  onElapsed?: (sec: number) => void
}

function fmt(totalSec: number): string {
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function SessionControls({ session, canStart, onElapsed }: SessionControlsProps): JSX.Element {
  const status = session.state.status
  const [elapsed, setElapsed] = useState(0)
  // Accumulated seconds across pause/resume cycles.
  const baseRef = useRef(0)
  const runStartRef = useRef<number | null>(null)

  // Timer ticks only while running.
  useEffect(() => {
    if (status === 'running') {
      if (runStartRef.current == null) runStartRef.current = Date.now()
      const tick = (): void => {
        const live = runStartRef.current ? Math.floor((Date.now() - runStartRef.current) / 1000) : 0
        setElapsed(baseRef.current + live)
      }
      tick()
      const id = window.setInterval(tick, 500)
      return () => window.clearInterval(id)
    }
    // Leaving running: bank the accumulated time.
    if (runStartRef.current != null) {
      baseRef.current += Math.floor((Date.now() - runStartRef.current) / 1000)
      runStartRef.current = null
      setElapsed(baseRef.current)
    }
    if (status === 'idle') {
      baseRef.current = 0
      setElapsed(0)
    }
    return undefined
  }, [status])

  useEffect(() => {
    onElapsed?.(elapsed)
  }, [elapsed, onElapsed])

  const idleOrEnded = status === 'idle' || status === 'ended'

  return (
    <div className="session-controls">
      <div
        className={`session-timer${status === 'running' ? ' is-running' : ''}${
          status === 'paused' ? ' is-paused' : ''
        }`}
        aria-live="off"
      >
        <span className="session-timer-value mono">{fmt(elapsed)}</span>
        <span className="session-timer-label">
          {status === 'running' ? 'Recording' : status === 'paused' ? 'Paused' : 'Session'}
        </span>
      </div>

      {idleOrEnded ? (
        <button
          className="btn btn-cta"
          disabled={!canStart}
          onClick={() => session.start()}
        >
          Start session
        </button>
      ) : (
        <>
          <div className="session-buttons">
            {status === 'running' ? (
              <button className="btn btn-ghost" onClick={() => session.pause()}>
                Pause
              </button>
            ) : (
              <button className="btn btn-primary" onClick={() => session.resume()}>
                Resume
              </button>
            )}
          </div>
          <button className="btn btn-cta" onClick={() => session.end()}>
            End session
          </button>
        </>
      )}

      {!canStart && idleOrEnded && (
        <span className="session-status-note">Select a movement to begin.</span>
      )}
    </div>
  )
}
