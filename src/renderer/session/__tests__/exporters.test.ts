import { describe, it, expect } from 'vitest'
import type { Observation, SessionState } from '../../../shared/types'
import { buildSummaryDoc, formatSummaryText, summaryToJSON } from '../exporters'

/** PRD §11 example observation: Right knee — Flexion. */
const kneeFlexion: Observation = {
  region: 'knee',
  side: 'right',
  movement: 'flexion',
  plane: 'sagittal',
  view_used: 'side',
  reps: 8,
  rom_min: 40,
  rom_max: 95,
  excursion: 55,
  target_rom: [0, 110],
  reliability: 'high',
  quality_flags: []
}

// Fixed start time so session_date is deterministic (2026-07-03, local).
const startedAt = new Date(2026, 6, 3, 10, 0, 0).getTime()

const state: SessionState = {
  status: 'ended',
  startedAt,
  durationMin: 14,
  observations: [kneeFlexion],
  notes: 'Improving, continue home program.',
  patientRef: 'AB-01'
}

describe('formatSummaryText (§11.1)', () => {
  const text = formatSummaryText(state)

  it('renders the header line with date and duration', () => {
    expect(text).toContain('Session: 2026-07-03  |  Duration: 14 min')
  })

  it('renders the Right knee — Flexion observation line with ROM numbers', () => {
    expect(text).toContain('Right knee — Flexion (sagittal/side)')
    expect(text).toContain('8 reps, ROM 40 to 95 deg (excursion 55). Target 0 to 110.')
  })

  it('includes the doctor notes section', () => {
    expect(text).toContain("Doctor's notes / assessment")
    expect(text).toContain('Improving, continue home program.')
  })
})

describe('summaryToJSON (§11.2 Zoho-ready shape)', () => {
  const parsed = JSON.parse(summaryToJSON(state))

  it('matches the §11.2 top-level fields', () => {
    expect(parsed).toMatchObject({
      session_date: '2026-07-03',
      patient_ref: 'AB-01',
      duration_min: 14,
      doctor_notes: 'Improving, continue home program.'
    })
    expect(Array.isArray(parsed.observations)).toBe(true)
  })

  it('deep-matches the §11.2 observation field names/shape', () => {
    expect(parsed.observations[0]).toEqual({
      region: 'knee',
      side: 'right',
      movement: 'flexion',
      plane: 'sagittal',
      view_used: 'side',
      reps: 8,
      rom_min: 40,
      rom_max: 95,
      excursion: 55,
      target_rom: [0, 110],
      reliability: 'high',
      quality_flags: []
    })
  })

  it('buildSummaryDoc returns the same structure it serialises', () => {
    expect(buildSummaryDoc(state)).toEqual(parsed)
  })
})
