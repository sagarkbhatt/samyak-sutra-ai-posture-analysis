/* ============================================================
   PatientPanel (Part E) — patient picker + search + new-patient
   form + demographics editor. Pure presentational against
   PatientPanelProps: App owns window.api.db calls and passes the
   (already filtered) patient list back down. Age/sex are optional
   and only refine the normative ROM comparison.
   ============================================================ */
import { useEffect, useState } from 'react'
import type { PatientInput, PatientRecord, Sex } from '@shared/types'
import type { PatientPanelProps } from '@shared/ui-contracts'
import './PatientPanel.css'

type Mode = 'list' | 'create' | 'edit'

const SEX_LABEL: Record<Sex, string> = { male: 'Male', female: 'Female', other: 'Other' }

function demographicsLine(p: PatientRecord): string {
  const bits: string[] = []
  if (p.age != null) bits.push(`${p.age} y`)
  if (p.sex != null) bits.push(SEX_LABEL[p.sex])
  return bits.join(' · ')
}

/** Shared create/edit demographics form. Ref is required; the rest optional. */
function PatientForm({
  heading,
  initial,
  submitLabel,
  onSubmit,
  onCancel
}: {
  heading: string
  initial: PatientInput | null
  submitLabel: string
  onSubmit: (input: PatientInput) => void
  onCancel: () => void
}): JSX.Element {
  const [ref, setRef] = useState(initial?.ref ?? '')
  const [name, setName] = useState(initial?.name ?? '')
  const [age, setAge] = useState(initial?.age != null ? String(initial.age) : '')
  const [sex, setSex] = useState<Sex | ''>(initial?.sex ?? '')

  const refOk = ref.trim().length > 0
  const ageNum = age.trim() === '' ? null : Number(age)
  const ageOk = ageNum == null || (Number.isFinite(ageNum) && ageNum >= 0 && ageNum <= 120)

  const submit = (): void => {
    if (!refOk || !ageOk) return
    onSubmit({
      ref: ref.trim(),
      name: name.trim() === '' ? null : name.trim(),
      age: ageNum,
      sex: sex === '' ? null : sex
    })
  }

  return (
    <form
      className="pp-form"
      aria-label={heading}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <span className="panel-section-title">{heading}</span>
      <label className="pp-field">
        <span className="pp-label">
          Reference <span className="pp-required">(required)</span>
        </span>
        <input
          className="pp-input"
          type="text"
          value={ref}
          placeholder="e.g. anonymised ref / initials"
          onChange={(e) => setRef(e.currentTarget.value)}
        />
      </label>
      <label className="pp-field">
        <span className="pp-label">Name (optional)</span>
        <input
          className="pp-input"
          type="text"
          value={name}
          placeholder="Patient name"
          onChange={(e) => setName(e.currentTarget.value)}
        />
      </label>
      <div className="pp-row">
        <label className="pp-field">
          <span className="pp-label">Age (optional)</span>
          <input
            className="pp-input pp-input-sm mono"
            type="number"
            inputMode="numeric"
            min={0}
            max={120}
            value={age}
            placeholder="—"
            onChange={(e) => setAge(e.currentTarget.value)}
          />
        </label>
        <label className="pp-field">
          <span className="pp-label">Sex (optional)</span>
          <select
            className="pp-input pp-select"
            value={sex}
            onChange={(e) => setSex(e.currentTarget.value as Sex | '')}
          >
            <option value="">Not specified</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="other">Other</option>
          </select>
        </label>
      </div>
      <p className="pp-hint">Age and sex only refine the normative ROM comparison.</p>
      {!ageOk && <p className="pp-error">Age must be between 0 and 120.</p>}
      <div className="pp-form-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={!refOk || !ageOk}>
          {submitLabel}
        </button>
      </div>
    </form>
  )
}

export function PatientPanel({
  patients,
  active,
  onSelect,
  onCreate,
  onUpdate,
  onSearch
}: PatientPanelProps): JSX.Element {
  const [mode, setMode] = useState<Mode>('list')
  const [query, setQuery] = useState('')

  // Leave the edit form if the active patient disappears externally.
  useEffect(() => {
    if (mode === 'edit' && !active) setMode('list')
  }, [mode, active])

  if (mode === 'create') {
    return (
      <div className="pp">
        <PatientForm
          heading="New patient"
          initial={null}
          submitLabel="Create patient"
          onSubmit={(input) => {
            onCreate(input)
            setMode('list')
          }}
          onCancel={() => setMode('list')}
        />
      </div>
    )
  }

  if (mode === 'edit' && active) {
    return (
      <div className="pp">
        <PatientForm
          heading={`Edit ${active.ref}`}
          initial={active}
          submitLabel="Save changes"
          onSubmit={(input) => {
            onUpdate(active.id, input)
            setMode('list')
          }}
          onCancel={() => setMode('list')}
        />
      </div>
    )
  }

  return (
    <div className="pp">
      <div className="pp-head">
        <span className="panel-section-title">Patient</span>
        <button className="btn btn-ghost pp-new" onClick={() => setMode('create')}>
          + New patient
        </button>
      </div>

      {/* Active patient card */}
      {active ? (
        <div className="pp-active" aria-label="Active patient">
          <div className="pp-active-main">
            <span className="pp-active-ref">{active.ref}</span>
            {active.name && <span className="pp-active-name">{active.name}</span>}
            <span className="pp-active-meta">
              {demographicsLine(active) || 'No demographics — norms use the movement target'}
            </span>
          </div>
          <div className="pp-active-actions">
            <button className="btn btn-ghost" onClick={() => setMode('edit')}>
              Edit
            </button>
            <button
              className="btn btn-ghost"
              onClick={() => onSelect(null)}
              title="Continue without a patient record"
            >
              Clear
            </button>
          </div>
        </div>
      ) : (
        <p className="pp-none">
          No patient selected — observations will not be saved to a history.
        </p>
      )}

      {/* Search + list */}
      <input
        className="pp-input"
        type="search"
        placeholder="Search by ref or name…"
        aria-label="Search patients"
        value={query}
        onChange={(e) => {
          setQuery(e.currentTarget.value)
          onSearch(e.currentTarget.value)
        }}
      />
      <div className="pp-list" role="listbox" aria-label="Patients">
        {patients.length === 0 ? (
          <p className="pp-none">{query ? 'No patients match.' : 'No patients yet.'}</p>
        ) : (
          patients.map((p) => {
            const isActive = active?.id === p.id
            return (
              <button
                key={p.id}
                role="option"
                aria-selected={isActive}
                className={`pp-item${isActive ? ' is-active' : ''}`}
                onClick={() => onSelect(isActive ? null : p)}
              >
                <span className="pp-item-ref">{p.ref}</span>
                {p.name && <span className="pp-item-name">{p.name}</span>}
                <span className="pp-item-meta">{demographicsLine(p) || '—'}</span>
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}
