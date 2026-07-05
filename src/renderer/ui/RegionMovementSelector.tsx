/* RegionMovementSelector — two-step Region -> Movement selection from
   config, plus a Left/Right/Bilateral segmented control (only when the
   movement declares sides). On select it surfaces the scripted
   `instruction` banner and the required-view indicator (§8.4, §9.3),
   and emits an ActiveSelection { movement, side }. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { MovementDef, Region, Side, ViewKind } from '@shared/types'
import type { ActiveSelection } from '@shared/ui-contracts'
import { REGION_LABELS, REGIONS, movementsByRegion } from '@shared/config/config'
import './RegionMovementSelector.css'

export interface RegionMovementSelectorProps {
  selection: ActiveSelection | null
  onChange: (selection: ActiveSelection | null) => void
  /** Locked while a session is running so the movement can't change mid-run. */
  disabled?: boolean
}

const SIDE_LABEL: Record<Side, string> = { left: 'Left', right: 'Right', bilateral: 'Bilateral' }
const VIEW_LABEL: Record<ViewKind, string> = { front: 'Face the camera (front view)', side: 'Stand side-on (side view)', angled: 'Angled view' }

function defaultSide(m: MovementDef): Side | 'center' {
  return m.sides.length > 0 ? m.sides[0] : 'center'
}

export function RegionMovementSelector({
  selection,
  onChange,
  disabled
}: RegionMovementSelectorProps): JSX.Element {
  const activeMovement = selection?.movement ?? null
  const [region, setRegion] = useState<Region>(activeMovement?.region ?? REGIONS[0])

  // Keep the visible region in sync if selection is set externally.
  useEffect(() => {
    if (activeMovement) setRegion(activeMovement.region)
  }, [activeMovement])

  const movements = useMemo(() => movementsByRegion(region), [region])

  const pickMovement = useCallback(
    (m: MovementDef) => {
      onChange({ movement: m, side: defaultSide(m) })
    },
    [onChange]
  )

  const pickSide = useCallback(
    (side: Side | 'center') => {
      if (!activeMovement) return
      onChange({ movement: activeMovement, side })
    },
    [activeMovement, onChange]
  )

  return (
    <div className="rms">
      {/* Step 1 — Region */}
      <div className="rms-group">
        <span className="panel-section-title">1 · Region</span>
        <div className="rms-chips" role="tablist" aria-label="Body region">
          {REGIONS.map((r) => (
            <button
              key={r}
              role="tab"
              aria-selected={region === r}
              className={`rms-chip${region === r ? ' is-active' : ''}`}
              disabled={disabled}
              onClick={() => setRegion(r)}
            >
              {REGION_LABELS[r]}
            </button>
          ))}
        </div>
      </div>

      {/* Step 2 — Movement */}
      <div className="rms-group">
        <span className="panel-section-title">2 · Movement</span>
        <div className="rms-movements" role="listbox" aria-label="Movement">
          {movements.map((m) => {
            const active = activeMovement?.id === m.id
            const coarse = m.reliability === 'coarse'
            return (
              <button
                key={m.id}
                role="option"
                aria-selected={active}
                className={`rms-move${active ? ' is-active' : ''}${coarse ? ' is-coarse' : ''}`}
                disabled={disabled}
                title={coarse ? 'Coarse: directionally useful, not goniometric (depth-limited)' : undefined}
                onClick={() => pickMovement(m)}
              >
                <span className="rms-move-label">{m.label}</span>
                <span className="rms-move-meta">
                  {m.kind === 'posture' && <span className="chip chip-muted">Static</span>}
                  {m.kind === 'functional' && <span className="chip chip-functional">Functional</span>}
                  <span className={`chip chip-${m.reliability}`}>{m.reliability}</span>
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Step 3 — Side (only when the movement supports sides) */}
      {activeMovement && activeMovement.sides.length > 0 && (
        <div className="rms-group">
          <span className="panel-section-title">3 · Side</span>
          <div className="rms-seg" role="group" aria-label="Side">
            {activeMovement.sides.map((s) => (
              <button
                key={s}
                className={selection?.side === s ? 'is-active' : ''}
                aria-pressed={selection?.side === s}
                disabled={disabled}
                onClick={() => pickSide(s)}
              >
                {SIDE_LABEL[s]}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Scripted instruction + required-view indicator (§9.3) */}
      {activeMovement && (
        <div className="rms-banner" role="region" aria-label="Positioning instruction">
          <div className="rms-banner-body">
            <span className="rms-banner-title">Say to the patient</span>
            <p className="rms-banner-text">{activeMovement.instruction}</p>
            <span className="rms-banner-view">
              <span className="chip chip-medium">Required view</span>
              {VIEW_LABEL[activeMovement.requiredView]}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
