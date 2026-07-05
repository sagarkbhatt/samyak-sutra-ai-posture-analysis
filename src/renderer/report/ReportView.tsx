/* ============================================================
   ReportView (Part E) — the enhanced session report, superseding
   the V1 SummaryScreen. Patient header + session meta + narrative
   + per-region observation tables (target vs measured, normative
   %/deficit, quality, confidence, flags, editable per-obs notes)
   + asymmetry pairs + inline trend sparklines + doctor notes +
   calibration status + print/PDF. Self-contained against
   ReportViewProps; App owns persistence and printReportPdf.
   ============================================================ */
import type { Observation, Region, TrendPoint } from '@shared/types'
import type { ReportViewProps } from '@shared/ui-contracts'
import { REGION_LABELS } from '@shared/config/config'
import { computeAsymmetryPairs, generateNarrative, normativeDeficit, normativePct } from './narrative'
import './ReportView.css'

function sideLabel(obs: Observation): string {
  if (obs.side === 'left') return 'Left'
  if (obs.side === 'right') return 'Right'
  if (obs.side === 'bilateral') return 'Bilateral'
  return '—'
}

function fmtPct01(v: number | null | undefined): string {
  return v == null ? '—' : `${Math.round(v * 100)}%`
}

/** Observations grouped by region, keeping each obs's session index for edits. */
function groupByRegion(observations: Observation[]): { region: Region; items: { obs: Observation; index: number }[] }[] {
  const groups = new Map<Region, { obs: Observation; index: number }[]>()
  observations.forEach((obs, index) => {
    if (!groups.has(obs.region)) groups.set(obs.region, [])
    groups.get(obs.region)?.push({ obs, index })
  })
  return Array.from(groups.entries()).map(([region, items]) => ({ region, items }))
}

/* ---- Inline SVG sparkline: excursion over sessions (single teal series;
       values live as text beside it, so it prints and reads color-free) ---- */
function Sparkline({ points, label }: { points: TrendPoint[]; label: string }): JSX.Element {
  const w = 160
  const h = 40
  const pad = 5
  const vals = points.map((p) => p.excursion)
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const span = max - min || 1
  const x = (i: number): number =>
    vals.length === 1 ? w / 2 : pad + (i / (vals.length - 1)) * (w - pad * 2)
  const y = (v: number): number => h - pad - ((v - min) / span) * (h - pad * 2)
  const d = vals
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)
    .join(' ')
  return (
    <svg
      className="rv-spark"
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={`${label} excursion over ${vals.length} sessions`}
    >
      <path d={d} fill="none" stroke="var(--teal)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(vals.length - 1)} cy={y(vals[vals.length - 1])} r={3} fill="var(--teal)" stroke="var(--white)" strokeWidth={1} />
    </svg>
  )
}

export function ReportView({
  session,
  patient,
  calibration,
  trends,
  onEditObservation,
  onEditNotes,
  onExportPdf,
  onClose
}: ReportViewProps): JSX.Element {
  const date = session.startedAt ? new Date(session.startedAt).toISOString().slice(0, 10) : '—'
  const groups = groupByRegion(session.observations)
  const pairs = computeAsymmetryPairs(session.observations)
  const narrative = generateNarrative(session, patient, trends)
  const trendEntries = Object.entries(trends)
    .filter(([, pts]) => pts.length >= 2)
    .map(([label, pts]) => ({ label, points: [...pts].sort((a, b) => a.started_at - b.started_at) }))
  const calibrated = calibration?.calibrated === true

  return (
    <div className="rv-root" role="dialog" aria-label="Assessment report">
      <div className="rv-page">
        {/* ---- Header ---- */}
        <header className="rv-header">
          <div>
            <h1 className="rv-title">Assessment report</h1>
            <p className="rv-brand">Samyak Sutra · AI Posture Analysis</p>
          </div>
          <div className="rv-actions no-print">
            <button className="btn btn-primary" onClick={onExportPdf}>
              Export PDF
            </button>
            <button className="btn btn-ghost" onClick={onClose} aria-label="Close report">
              Close
            </button>
          </div>
        </header>

        {/* ---- Patient + session meta ---- */}
        <section className="rv-meta" aria-label="Patient and session">
          <div className="rv-meta-item">
            <span className="rv-meta-label">Patient ref</span>
            <span className="rv-meta-value">{patient?.ref ?? (session.patientRef.trim() || '—')}</span>
          </div>
          <div className="rv-meta-item">
            <span className="rv-meta-label">Name</span>
            <span className="rv-meta-value">{patient?.name ?? '—'}</span>
          </div>
          <div className="rv-meta-item">
            <span className="rv-meta-label">Age / sex</span>
            <span className="rv-meta-value">
              {patient?.age != null ? `${patient.age} y` : '—'}
              {patient?.sex ? ` / ${patient.sex}` : ''}
            </span>
          </div>
          <div className="rv-meta-item">
            <span className="rv-meta-label">Session date</span>
            <span className="rv-meta-value mono">{date}</span>
          </div>
          <div className="rv-meta-item">
            <span className="rv-meta-label">Duration</span>
            <span className="rv-meta-value mono">{session.durationMin} min</span>
          </div>
          <div className="rv-meta-item">
            <span className="rv-meta-label">Observations</span>
            <span className="rv-meta-value mono">{session.observations.length}</span>
          </div>
        </section>

        {/* ---- Calibration status line ---- */}
        <p className={`rv-calibration ${calibrated ? 'is-calibrated' : 'is-uncalibrated'}`}>
          {calibrated
            ? `Calibrated — measurements are relative to this patient's neutral posture` +
              `${calibration?.neutral ? ` (capture confidence ${Math.round(calibration.neutral.confidence * 100)}%)` : ''}.`
            : 'Uncalibrated — measurements use a geometric zero. Reduced accuracy.'}
        </p>

        {/* ---- Narrative ---- */}
        <section className="rv-section" aria-label="Clinical narrative">
          <h2 className="rv-h2">Clinical narrative</h2>
          {narrative.map((p, i) => (
            <p key={i} className="rv-narrative-p">
              {p}
            </p>
          ))}
        </section>

        {/* ---- Observations per region ---- */}
        <section className="rv-section" aria-label="Observations">
          <h2 className="rv-h2">Observations</h2>
          {groups.length === 0 && <p className="rv-empty">No movements were captured this session.</p>}
          {groups.map(({ region, items }) => (
            <div key={region} className="rv-region">
              <h3 className="rv-h3">{REGION_LABELS[region] ?? region}</h3>
              <div className="rv-table-wrap">
                <table className="rv-table">
                  <thead>
                    <tr>
                      <th>Movement</th>
                      <th>Side</th>
                      <th>View</th>
                      <th className="rv-n">Measured</th>
                      <th className="rv-n">Target</th>
                      <th className="rv-n">Norm %</th>
                      <th className="rv-n">Deficit</th>
                      <th className="rv-n">Asym</th>
                      <th className="rv-n">Quality</th>
                      <th className="rv-n">Conf</th>
                      <th>Reliability</th>
                      <th>Flags</th>
                      <th className="rv-note-col">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map(({ obs, index }) => {
                      const pct = normativePct(obs)
                      const deficit = normativeDeficit(obs)
                      const flags = [...obs.quality_flags, ...(obs.compensation_flags ?? [])]
                      return (
                        <tr key={index}>
                          <td>{obs.movement}</td>
                          <td>{sideLabel(obs)}</td>
                          <td className="rv-muted">{obs.view_used}</td>
                          <td className="rv-n mono">
                            {obs.posture_value != null && obs.excursion <= 0
                              ? `${obs.posture_value}° static`
                              : `${obs.rom_min}–${obs.rom_max}° (${obs.excursion}°)`}
                          </td>
                          <td className="rv-n mono rv-muted">
                            {obs.target_rom[0]}–{obs.target_rom[1]}°
                          </td>
                          <td className="rv-n mono">{pct != null ? `${Math.round(pct)}%` : '—'}</td>
                          <td className="rv-n mono">
                            {deficit != null && deficit > 0 ? `${Math.round(deficit)}°` : '—'}
                          </td>
                          <td className="rv-n mono">
                            {obs.asymmetry_pct != null ? `${Math.round(Math.abs(obs.asymmetry_pct))}%` : '—'}
                          </td>
                          <td className="rv-n mono" title="Smoothness · consistency">
                            {obs.smoothness != null || obs.consistency != null
                              ? `${fmtPct01(obs.smoothness)} · ${fmtPct01(obs.consistency)}`
                              : '—'}
                          </td>
                          <td className="rv-n mono">{fmtPct01(obs.confidence)}</td>
                          <td>
                            <span className={`chip chip-${obs.reliability}`}>{obs.reliability}</span>
                            {obs.calibrated === false && (
                              <span className="chip chip-muted" title="Captured without calibration">
                                uncal
                              </span>
                            )}
                          </td>
                          <td>
                            {flags.length === 0 ? (
                              <span className="rv-muted">—</span>
                            ) : (
                              flags.map((f) => (
                                <span key={f} className="chip chip-low rv-flag">
                                  {f.replace(/[_-]+/g, ' ')}
                                </span>
                              ))
                            )}
                          </td>
                          <td className="rv-note-col">
                            <input
                              className="rv-note-input no-print"
                              type="text"
                              placeholder="Add note…"
                              aria-label={`Note for ${obs.movement}`}
                              value={obs.note ?? ''}
                              onChange={(e) => onEditObservation(index, { note: e.currentTarget.value })}
                            />
                            <span className="rv-note-print">{obs.note ?? ''}</span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </section>

        {/* ---- Asymmetry pairs ---- */}
        {pairs.length > 0 && (
          <section className="rv-section" aria-label="Bilateral asymmetry">
            <h2 className="rv-h2">Bilateral asymmetry</h2>
            <div className="rv-table-wrap">
              <table className="rv-table">
                <thead>
                  <tr>
                    <th>Movement</th>
                    <th className="rv-n">Left</th>
                    <th className="rv-n">Right</th>
                    <th className="rv-n">Asymmetry</th>
                    <th>Weaker side</th>
                  </tr>
                </thead>
                <tbody>
                  {pairs.map((p) => (
                    <tr key={p.movement}>
                      <td>
                        {REGION_LABELS[p.region] ?? p.region} — {p.movement}
                      </td>
                      <td className="rv-n mono">{p.left.excursion}°</td>
                      <td className="rv-n mono">{p.right.excursion}°</td>
                      <td className="rv-n mono">{Math.round(p.asymmetryPct)}%</td>
                      <td>{p.weakerSide ?? 'Even'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* ---- Trends ---- */}
        {trendEntries.length > 0 && (
          <section className="rv-section" aria-label="Trends">
            <h2 className="rv-h2">Trend vs previous sessions</h2>
            <div className="rv-trends">
              {trendEntries.map(({ label, points }) => {
                const first = points[0].excursion
                const last = points[points.length - 1].excursion
                const delta = Math.round(last - first)
                return (
                  <div key={label} className="rv-trend">
                    <span className="rv-trend-label">{label}</span>
                    <Sparkline points={points} label={label} />
                    <span className="rv-trend-value mono">
                      {Math.round(first)}° → {Math.round(last)}°{' '}
                      <span className={delta >= 0 ? 'rv-trend-up' : 'rv-trend-down'}>
                        ({delta >= 0 ? '+' : ''}
                        {delta}°)
                      </span>
                    </span>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* ---- Doctor notes ---- */}
        <section className="rv-section" aria-label="Doctor notes">
          <h2 className="rv-h2">Doctor&rsquo;s notes / assessment</h2>
          <textarea
            className="rv-notes no-print"
            rows={6}
            placeholder="Free-text assessment, plan, and any qualitative observations…"
            value={session.notes}
            onChange={(e) => onEditNotes(e.currentTarget.value)}
          />
          <p className="rv-notes-print">{session.notes.trim() || '—'}</p>
        </section>

        <footer className="rv-footer">
          Generated by Samyak Sutra AI Posture Analysis — assistive measurement from monocular
          video; not a substitute for clinical judgement.
        </footer>
      </div>
    </div>
  )
}
