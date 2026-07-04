/* ============================================================
   LiveReadouts (Agent 5/WS5, §8.8) — the glanceable HUD over the stage.

   Shows, at a glance during a live consult (and readable to the
   patient once the window is screen-shared):
     • selected region / movement (+ side);
     • current active angle;
     • min / max / excursion for the movement's ROM;
     • rep count;
     • session timer (from props.sessionTimerSec);
     • live Front / Side / Angled view indicator;
     • a reliability chip — including the V2 'coarse' tier
       (directionally useful, not goniometric);
     • V2 frame quality: landmark visibility, segment (depth) sanity
       and the paused/moving state driving the velocity gate;
     • the value + confidence of the last hold-to-measure capture.

   Honest confidence (§8.6): when the current view can't support the
   selected movement (gate.usable === false) the angle/ROM numbers are
   greyed and the nudge is surfaced, rather than shown as solid values.
   ============================================================ */
import type { LiveReadoutsProps } from '@shared/ui-contracts'
import type { Reliability, ViewKind } from '@shared/types'
import { lastCaptureOf } from './captureLoop'
import './readouts.css'

const VIEW_LABEL: Record<ViewKind, string> = {
  front: 'Front',
  side: 'Side',
  angled: 'Angled'
}

const REGION_LABEL: Record<string, string> = {
  neck: 'Neck',
  shoulder: 'Shoulder',
  elbow: 'Elbow',
  trunk: 'Trunk',
  hip: 'Hip',
  knee: 'Knee',
  ankle: 'Ankle',
  posture: 'Posture'
}

function fmtDeg(n: number | null | undefined): string {
  return n == null ? '—' : `${Math.round(n)}°`
}

function fmtPct(n: number | null | undefined): string {
  return n == null ? '—' : `${Math.round(n * 100)}%`
}

function fmtTimer(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec))
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
}

function chipClass(r: Reliability): string {
  return `chip chip-${r}`
}

export function LiveReadouts(props: LiveReadoutsProps): JSX.Element {
  const { analysis, selection, sessionTimerSec } = props

  const movement = selection?.movement ?? null
  const side = selection?.side ?? null
  const regionText = movement ? REGION_LABEL[movement.region] ?? movement.region : '—'
  const sideText = side && side !== 'center' ? ` · ${side}` : ''

  const view = analysis?.view.view ?? null
  const gate = analysis?.gate ?? null
  const usable = gate?.usable ?? false
  const rom = analysis?.rom ?? null
  const angle = analysis?.activeAngleDeg ?? null
  const quality = analysis?.quality ?? null
  const lastCapture = lastCaptureOf(analysis)

  // Grey the value block when the live view can't support the movement (§8.6).
  const valClass = usable ? 'ss-hud-val mono' : 'ss-hud-val mono greyed'

  return (
    <div className="ss-hud" role="group" aria-label="Live posture readouts">
      {/* Top row: movement identity + session timer */}
      <div className="ss-hud-head">
        <div className="ss-hud-title">
          <span className="ss-hud-region">{regionText}</span>
          <span className="ss-hud-movement">
            {movement ? movement.label : 'No movement selected'}
            {sideText}
          </span>
        </div>
        <div className="ss-hud-timer mono" aria-label="Session time">
          {fmtTimer(sessionTimerSec)}
        </div>
      </div>

      {/* Big current-angle readout */}
      <div className="ss-hud-current">
        <span className="ss-hud-current-label">Current</span>
        <span className={`ss-hud-current-val mono${usable ? '' : ' greyed'}`}>
          {fmtDeg(angle)}
        </span>
      </div>

      {/* ROM stats grid */}
      <div className="ss-hud-stats">
        <div className="ss-hud-stat">
          <span className="ss-hud-stat-k">Min</span>
          <span className={valClass}>{fmtDeg(rom?.minDeg)}</span>
        </div>
        <div className="ss-hud-stat">
          <span className="ss-hud-stat-k">Max</span>
          <span className={valClass}>{fmtDeg(rom?.maxDeg)}</span>
        </div>
        <div className="ss-hud-stat">
          <span className="ss-hud-stat-k">Excursion</span>
          <span className={valClass}>{fmtDeg(rom?.excursionDeg)}</span>
        </div>
        <div className="ss-hud-stat">
          <span className="ss-hud-stat-k">Reps</span>
          <span className="ss-hud-val mono">{rom?.reps ?? 0}</span>
        </div>
      </div>

      {/* V2: per-frame quality — visibility, depth sanity, motion state */}
      {quality ? (
        <div className="ss-hud-quality" aria-label="Frame quality">
          <span className="ss-hud-q mono">vis {fmtPct(quality.visibility)}</span>
          <span className={`ss-hud-q${quality.segmentSanityOk ? '' : ' ss-hud-q-warn'}`}>
            {quality.segmentSanityOk ? 'depth ok' : 'depth ?'}
          </span>
          <span className={`ss-hud-q${quality.paused ? ' ss-hud-q-ok' : ''}`}>
            {quality.paused ? 'still' : 'moving'}
          </span>
        </div>
      ) : null}

      {/* V2: last hold-to-measure capture — aggregated value + confidence */}
      {lastCapture ? (
        <div className="ss-hud-capture" aria-label="Last capture">
          <span className="ss-hud-stat-k">Last capture</span>
          <span className="ss-hud-val mono">
            {fmtDeg(lastCapture.valueDeg)} · conf {fmtPct(lastCapture.confidence)}
          </span>
        </div>
      ) : null}

      {/* Bottom row: live view indicator + reliability chip (+ nudge) */}
      <div className="ss-hud-foot">
        <div className="ss-hud-view">
          <span className="ss-hud-view-dot" data-view={view ?? 'none'} aria-hidden />
          <span className="ss-hud-view-label">{view ? VIEW_LABEL[view] : '—'}</span>
        </div>
        {gate ? (
          <span className={chipClass(gate.reliability)}>{gate.reliability}</span>
        ) : (
          <span className="chip chip-muted">no signal</span>
        )}
      </div>

      {gate && !usable && gate.nudge ? (
        <div className="ss-hud-nudge">{gate.nudge}</div>
      ) : null}
    </div>
  )
}
