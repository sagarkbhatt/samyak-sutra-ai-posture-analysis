/* ============================================================
   Summary screen (§8.9, §11) — shown on End Session.
   Editable clinical table of observations, patient-ref field,
   free-text assessment, and Copy / Download JSON actions.
   Minimalist, teal-primary, on-brand.
   ============================================================ */
import React, { useState } from 'react'
import type { Observation } from '../../shared/types'
import type { SummaryScreenProps } from '../../shared/ui-contracts'
import { REGION_LABELS } from '../../shared/config/config'
import { formatSummaryText, summaryToJSON, copyToClipboard, downloadJSON } from './exporters'
import './SummaryScreen.css'

/** Controlled numeric cell that writes back an integer patch onEdit. */
function NumberCell({
  value,
  onChange,
  ariaLabel
}: {
  value: number
  onChange: (n: number) => void
  ariaLabel: string
}): React.ReactElement {
  return (
    <input
      className="ss-num mono"
      type="number"
      inputMode="numeric"
      aria-label={ariaLabel}
      value={Number.isFinite(value) ? value : 0}
      onChange={(e) => {
        const n = e.currentTarget.valueAsNumber
        onChange(Number.isFinite(n) ? n : 0)
      }}
    />
  )
}

function sideLabel(obs: Observation): string {
  if (obs.side === 'left') return 'Left'
  if (obs.side === 'right') return 'Right'
  if (obs.side === 'bilateral') return 'Bilateral'
  return '—'
}

export function SummaryScreen(props: SummaryScreenProps): React.ReactElement {
  const { session, onEditObservation, onEditNotes, onEditPatientRef, onClose } = props
  const [copied, setCopied] = useState(false)

  const handleCopy = async (): Promise<void> => {
    const ok = await copyToClipboard(formatSummaryText(session))
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    }
  }

  const handleDownload = (): void => {
    const date = session.startedAt ? new Date(session.startedAt) : new Date()
    const stamp = date.toISOString().slice(0, 10)
    const ref = session.patientRef.trim().replace(/[^a-zA-Z0-9_-]+/g, '-')
    const filename = `posture-summary_${stamp}${ref ? `_${ref}` : ''}.json`
    downloadJSON(summaryToJSON(session), filename)
  }

  return (
    <div className="ss-root" role="dialog" aria-label="Session summary">
      <div className="ss-panel">
        <header className="ss-header">
          <div>
            <h1 className="ss-title">Session summary</h1>
            <p className="ss-sub mono">
              {session.durationMin} min · {session.observations.length}{' '}
              {session.observations.length === 1 ? 'observation' : 'observations'}
            </p>
          </div>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close summary">
            Close
          </button>
        </header>

        <label className="ss-field">
          <span className="ss-label">Patient reference</span>
          <input
            className="ss-input"
            type="text"
            placeholder="e.g. anonymised ref / initials"
            value={session.patientRef}
            onChange={(e) => onEditPatientRef(e.currentTarget.value)}
          />
        </label>

        <section className="ss-section">
          <h2 className="ss-h2">Observations</h2>
          {session.observations.length === 0 ? (
            <p className="ss-empty">No movements were logged this session.</p>
          ) : (
            <div className="ss-table-wrap">
              <table className="ss-table">
                <thead>
                  <tr>
                    <th>Region</th>
                    <th>Side</th>
                    <th>Movement</th>
                    <th>Plane / view</th>
                    <th className="ss-n">Reps</th>
                    <th className="ss-n">ROM min</th>
                    <th className="ss-n">ROM max</th>
                    <th className="ss-n">Excursion</th>
                    <th>Target</th>
                  </tr>
                </thead>
                <tbody>
                  {session.observations.map((obs, i) => (
                    <tr key={`${obs.region}-${obs.side}-${obs.movement}-${i}`}>
                      <td>{REGION_LABELS[obs.region] ?? obs.region}</td>
                      <td>{sideLabel(obs)}</td>
                      <td>{obs.movement}</td>
                      <td className="ss-muted">
                        {obs.plane} / {obs.view_used}
                      </td>
                      <td className="ss-n">
                        <NumberCell
                          value={obs.reps}
                          ariaLabel={`Reps for ${obs.movement}`}
                          onChange={(reps) => onEditObservation(i, { reps })}
                        />
                      </td>
                      <td className="ss-n">
                        <NumberCell
                          value={obs.rom_min}
                          ariaLabel={`ROM min for ${obs.movement}`}
                          onChange={(rom_min) => onEditObservation(i, { rom_min })}
                        />
                      </td>
                      <td className="ss-n">
                        <NumberCell
                          value={obs.rom_max}
                          ariaLabel={`ROM max for ${obs.movement}`}
                          onChange={(rom_max) => onEditObservation(i, { rom_max })}
                        />
                      </td>
                      <td className="ss-n">
                        <NumberCell
                          value={obs.excursion}
                          ariaLabel={`Excursion for ${obs.movement}`}
                          onChange={(excursion) => onEditObservation(i, { excursion })}
                        />
                      </td>
                      <td className="ss-muted mono">
                        {obs.target_rom[0]}–{obs.target_rom[1]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <label className="ss-field">
          <span className="ss-label">Doctor's notes / assessment</span>
          <textarea
            className="ss-textarea"
            rows={6}
            placeholder="Free-text assessment, plan, and any qualitative observations…"
            value={session.notes}
            onChange={(e) => onEditNotes(e.currentTarget.value)}
          />
        </label>

        <footer className="ss-actions">
          <button className="btn btn-primary" onClick={handleCopy}>
            {copied ? 'Copied ✓' : 'Copy to clipboard'}
          </button>
          <button className="btn btn-ghost" onClick={handleDownload}>
            Download JSON
          </button>
        </footer>
      </div>
    </div>
  )
}
