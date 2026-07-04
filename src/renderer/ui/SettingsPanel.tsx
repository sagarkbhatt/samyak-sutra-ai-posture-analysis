/* ============================================================
   SettingsPanel (Part E) — grouped accuracy/session controls for
   AppSettings with plain-language help text per control and a
   reset-to-defaults action. Pure presentational against
   SettingsPanelProps: App owns persistence (settingsStorage) and
   feeding the live loop via CaptureLoopHandle.setSettings().
   ============================================================ */
import type { AppSettings } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/types'
import type { SettingsPanelProps } from '@shared/ui-contracts'
import './SettingsPanel.css'

/** Labelled numeric control with plain-language help text. */
function NumberField({
  label,
  help,
  value,
  min,
  max,
  step,
  unit,
  onCommit
}: {
  label: string
  help: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  onCommit: (n: number) => void
}): JSX.Element {
  return (
    <label className="sp-field">
      <span className="sp-field-head">
        <span className="sp-field-label">{label}</span>
        <span className="sp-field-input">
          <input
            className="sp-num mono"
            type="number"
            inputMode="decimal"
            value={value}
            min={min}
            max={max}
            step={step}
            aria-label={label}
            onChange={(e) => {
              const n = e.currentTarget.valueAsNumber
              if (Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, n)))
            }}
          />
          {unit && <span className="sp-unit">{unit}</span>}
        </span>
      </span>
      <span className="sp-help">{help}</span>
    </label>
  )
}

export function SettingsPanel({
  settings,
  onChange,
  onResetDefaults,
  onClose
}: SettingsPanelProps): JSX.Element {
  const oneEuro = (patch: Partial<AppSettings['oneEuro']>): void =>
    onChange({ oneEuro: { ...settings.oneEuro, ...patch } })

  return (
    <div className="sp-root" role="dialog" aria-modal="true" aria-label="Settings">
      <div className="sp-card">
        <header className="sp-header">
          <div>
            <h2 className="sp-title">Settings</h2>
            <p className="sp-sub">Accuracy and session behaviour. Changes apply immediately.</p>
          </div>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close settings">
            Done
          </button>
        </header>

        <div className="sp-body">
          {/* ---- Smoothing (One-Euro filter) ---- */}
          <section className="sp-group">
            <h3 className="panel-section-title">Smoothing (One-Euro filter)</h3>
            <NumberField
              label="Minimum cutoff"
              help="How much slow jitter is smoothed away. Lower = steadier skeleton but slower to follow gentle movement."
              value={settings.oneEuro.minCutoff}
              min={0.05}
              max={5}
              step={0.05}
              unit="Hz"
              onCommit={(minCutoff) => oneEuro({ minCutoff })}
            />
            <NumberField
              label="Speed coefficient (beta)"
              help="How quickly smoothing relaxes when the patient moves fast. Higher = less lag during quick movements, slightly more jitter."
              value={settings.oneEuro.beta}
              min={0}
              max={0.1}
              step={0.001}
              onCommit={(beta) => oneEuro({ beta })}
            />
            <NumberField
              label="Derivative cutoff"
              help="Smoothing applied to the speed estimate itself. The default is right for almost everyone."
              value={settings.oneEuro.dCutoff}
              min={0.05}
              max={5}
              step={0.05}
              unit="Hz"
              onCommit={(dCutoff) => oneEuro({ dCutoff })}
            />
          </section>

          {/* ---- Hold-to-measure capture ---- */}
          <section className="sp-group">
            <h3 className="panel-section-title">Hold-to-measure capture</h3>
            <NumberField
              label="Countdown"
              help="Delay after pressing Capture before sampling starts — time to say “hold it there”."
              value={settings.captureCountdownMs}
              min={0}
              max={10000}
              step={500}
              unit="ms"
              onCommit={(captureCountdownMs) => onChange({ captureCountdownMs })}
            />
            <NumberField
              label="Sampling window"
              help="How long the end-range hold is sampled. The logged value is the median of the good frames in this window, not a single frame."
              value={settings.captureWindowMs}
              min={500}
              max={10000}
              step={250}
              unit="ms"
              onCommit={(captureWindowMs) => onChange({ captureWindowMs })}
            />
            <NumberField
              label="Minimum samples"
              help="A capture fails (rather than logging a shaky number) unless at least this many trustworthy frames were collected."
              value={settings.captureMinSamples}
              min={1}
              max={100}
              step={1}
              unit="frames"
              onCommit={(captureMinSamples) => onChange({ captureMinSamples })}
            />
          </section>

          {/* ---- Measurement gates ---- */}
          <section className="sp-group">
            <h3 className="panel-section-title">Measurement gates</h3>
            <NumberField
              label="Pause velocity"
              help="Joint speed below which the joint counts as genuinely paused at end-range. Readings taken mid-swing are rejected."
              value={settings.pauseVelocityDegS}
              min={1}
              max={90}
              step={1}
              unit="°/s"
              onCommit={(pauseVelocityDegS) => onChange({ pauseVelocityDegS })}
            />
            <NumberField
              label="Segment tolerance"
              help="Limb lengths do not change: frames where a limb “stretches” beyond this fraction of its running median are depth errors and get dropped."
              value={settings.segmentSanityTolerance}
              min={0.05}
              max={1}
              step={0.05}
              unit="×"
              onCommit={(segmentSanityTolerance) => onChange({ segmentSanityTolerance })}
            />
          </section>

          {/* ---- Session ---- */}
          <section className="sp-group">
            <h3 className="panel-section-title">Session</h3>
            <label className="sp-field sp-field-check">
              <span className="sp-field-head">
                <span className="sp-field-label">Require calibration before start</span>
                <input
                  type="checkbox"
                  className="sp-check"
                  checked={settings.requireCalibration}
                  aria-label="Require calibration before start"
                  onChange={(e) => onChange({ requireCalibration: e.currentTarget.checked })}
                />
              </span>
              <span className="sp-help">
                Show the calibration step before a session can start. It can still be skipped, but
                skipping shows an “uncalibrated — reduced accuracy” warning.
              </span>
            </label>
          </section>
        </div>

        <footer className="sp-footer">
          <button
            className="btn btn-ghost sp-reset"
            onClick={onResetDefaults}
            title={`Restore: One-Euro ${DEFAULT_SETTINGS.oneEuro.minCutoff}/${DEFAULT_SETTINGS.oneEuro.beta}/${DEFAULT_SETTINGS.oneEuro.dCutoff}, countdown ${DEFAULT_SETTINGS.captureCountdownMs} ms, window ${DEFAULT_SETTINGS.captureWindowMs} ms`}
          >
            Reset to defaults
          </button>
          <button className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </footer>
      </div>
    </div>
  )
}
