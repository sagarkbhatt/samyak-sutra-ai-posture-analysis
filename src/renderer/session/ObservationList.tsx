/* ============================================================
   ObservationList (WS5, Plan Part C.2) — the live observation panel:
   review / re-measure / delete / reorder / per-observation note,
   updating as captures land during the session.

   Implements ObservationListProps (ui-contracts, frozen). Each row
   shows the movement (+region/side), the captured value — posture
   value for static readings, ROM range + excursion otherwise — a
   reliability badge (incl. the V2 'coarse' tier), capture confidence
   when present, an inline note editor and the row actions:
   re-measure (re-selects the movement+side), move up/down, optional
   annotated-snapshot export, and delete.

   Self-contained against the frozen props; wired in at integration.
   ============================================================ */
import React from 'react'
import type { Observation, Reliability } from '../../shared/types'
import type { ObservationListProps } from '../../shared/ui-contracts'
import { REGION_LABELS } from '../../shared/config/config'
import './ObservationList.css'

/** "flexion" -> "Flexion" (matches the exporters' §11.1 casing). */
function titleCase(text: string): string {
  if (!text) return text
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function sideLabel(obs: Observation): string {
  if (obs.side === 'left') return 'Left'
  if (obs.side === 'right') return 'Right'
  if (obs.side === 'bilateral') return 'Bilateral'
  return ''
}

/** Main value cell: static posture value, or ROM range + excursion. */
function valueText(obs: Observation): string {
  if (obs.region === 'posture' || obs.posture_value != null) {
    return `${Math.round(obs.posture_value ?? obs.rom_max)}°`
  }
  return `${Math.round(obs.rom_min)}–${Math.round(obs.rom_max)}° · exc ${Math.round(obs.excursion)}°`
}

function chipClass(r: Reliability): string {
  return `chip chip-${r}`
}

export function ObservationList(props: ObservationListProps): React.ReactElement {
  const { observations, onDelete, onReorder, onEditNote, onRemeasure, onSnapshot } = props

  return (
    <section className="ss-obslist" aria-label="Observations">
      <header className="ss-obslist-head">
        <h2 className="ss-obslist-title">Observations</h2>
        <span className="ss-obslist-count mono">{observations.length}</span>
      </header>

      {observations.length === 0 ? (
        <p className="ss-obslist-empty">
          No observations yet — capture one with the button below the stage.
        </p>
      ) : (
        <ol className="ss-obslist-items">
          {observations.map((obs, i) => {
            const side = sideLabel(obs)
            return (
              <li className="ss-obs" key={`${obs.movement}-${obs.side}-${i}`}>
                <div className="ss-obs-main">
                  <div className="ss-obs-id">
                    <span className="ss-obs-region">
                      {REGION_LABELS[obs.region] ?? obs.region}
                      {side ? ` · ${side}` : ''}
                    </span>
                    <span className="ss-obs-movement">{titleCase(obs.movement)}</span>
                  </div>
                  <div className="ss-obs-value mono">{valueText(obs)}</div>
                </div>

                <div className="ss-obs-meta">
                  <span className={chipClass(obs.reliability)}>{obs.reliability}</span>
                  {obs.confidence != null ? (
                    <span className="ss-obs-conf mono">
                      conf {Math.round(obs.confidence * 100)}%
                    </span>
                  ) : null}
                  {obs.compensation_flags && obs.compensation_flags.length > 0 ? (
                    <span className="ss-obs-comp" title={obs.compensation_flags.join(', ')}>
                      {obs.compensation_flags.length} compensation
                      {obs.compensation_flags.length === 1 ? '' : 's'}
                    </span>
                  ) : null}
                </div>

                <input
                  className="ss-obs-note"
                  type="text"
                  placeholder="Add note…"
                  aria-label={`Note for ${obs.movement}`}
                  value={obs.note ?? ''}
                  onChange={(e) => onEditNote(i, e.currentTarget.value)}
                />

                <div className="ss-obs-actions">
                  <button
                    className="ss-obs-act"
                    onClick={() => onRemeasure(i)}
                    title="Re-select this movement and measure again"
                  >
                    Re-measure
                  </button>
                  {onSnapshot ? (
                    <button
                      className="ss-obs-act"
                      onClick={() => onSnapshot(i)}
                      title="Export an annotated snapshot"
                    >
                      Snapshot
                    </button>
                  ) : null}
                  <span className="ss-obs-spacer" />
                  <button
                    className="ss-obs-act ss-obs-act-icon"
                    onClick={() => onReorder(i, i - 1)}
                    disabled={i === 0}
                    aria-label={`Move ${obs.movement} up`}
                    title="Move up"
                  >
                    ↑
                  </button>
                  <button
                    className="ss-obs-act ss-obs-act-icon"
                    onClick={() => onReorder(i, i + 1)}
                    disabled={i === observations.length - 1}
                    aria-label={`Move ${obs.movement} down`}
                    title="Move down"
                  >
                    ↓
                  </button>
                  <button
                    className="ss-obs-act ss-obs-act-danger"
                    onClick={() => onDelete(i)}
                    aria-label={`Delete ${obs.movement} observation`}
                    title="Delete"
                  >
                    Delete
                  </button>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
