/* V2 exporter coverage (WS5, Plan Part D-analytics): the copy-text and
   JSON exports carry the V2 Observation fields (normative %, asymmetry,
   compensations, quality, confidence, notes) while a V1-only observation
   still renders the exact V1 line (frozen §11.1/§11.2 — extend, don't
   reshape; the V1 expectations live in exporters.test.ts). */
import { describe, it, expect } from 'vitest'
import type { Observation, SessionState } from '../../../shared/types'
import { formatSummaryText, summaryToJSON } from '../exporters'

/** A hold-to-measure capture with the full V2 analytics payload. */
const v2Shoulder: Observation = {
  region: 'shoulder',
  side: 'left',
  movement: 'abduction',
  plane: 'frontal',
  view_used: 'front',
  reps: 3,
  rom_min: 5,
  rom_max: 150,
  excursion: 145,
  target_rom: [0, 180],
  reliability: 'high',
  quality_flags: ['low_visibility'],
  captured_at: 1_750_000_000_000,
  normative_pct: 82,
  normative_deficit: 30,
  asymmetry_pct: 12,
  compensation_flags: ['trunk_lean'],
  smoothness: 0.9,
  consistency: 0.85,
  confidence: 0.82,
  sample_count: 14,
  calibrated: true,
  note: 'guarded at end-range'
}

/** A plain V1 observation — must keep the exact V1 line shape. */
const v1Knee: Observation = {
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

/** A posture scan with multi-metric values. */
const v2Posture: Observation = {
  region: 'posture',
  side: null,
  movement: 'sagittal profile',
  plane: 'sagittal',
  view_used: 'side',
  reps: 0,
  rom_min: 0,
  rom_max: 44,
  excursion: 0,
  target_rom: [50, 90],
  reliability: 'medium',
  quality_flags: [],
  posture_value: 44,
  metric_values: { cva: 44, protraction: 12 },
  confidence: 0.9
}

const state: SessionState = {
  status: 'ended',
  startedAt: new Date(2026, 6, 4, 10, 0, 0).getTime(),
  durationMin: 20,
  observations: [v2Shoulder, v1Knee, v2Posture],
  notes: 'V2 export test.',
  patientRef: 'CD-02'
}

describe('formatSummaryText — V2 observation fields', () => {
  const text = formatSummaryText(state)

  it('includes normative % with deficit', () => {
    expect(text).toContain('Norm 82% (deficit 30 deg).')
  })

  it('includes bilateral asymmetry', () => {
    expect(text).toContain('Asymmetry 12%.')
  })

  it('includes compensation and quality flags', () => {
    expect(text).toContain('Compensations: trunk_lean.')
    expect(text).toContain('Quality: low_visibility.')
  })

  it('includes capture confidence and the per-observation note', () => {
    expect(text).toContain('Confidence 82%.')
    expect(text).toContain('Note: guarded at end-range')
  })

  it('lists posture-scan metric values', () => {
    expect(text).toContain('[cva 44 deg, protraction 12 deg]')
  })

  it('keeps the V1 line exactly V1-shaped for a V1-only observation', () => {
    expect(text).toContain(
      '- Right knee — Flexion (sagittal/side): 8 reps, ROM 40 to 95 deg (excursion 55). Target 0 to 110.'
    )
    const kneeLine = text.split('\n').find((l) => l.includes('Right knee')) ?? ''
    expect(kneeLine.endsWith('Target 0 to 110.')).toBe(true)
  })
})

describe('summaryToJSON — V2 observation fields', () => {
  const parsed = JSON.parse(summaryToJSON(state))

  it('serialises the full V2 analytics payload on captures', () => {
    expect(parsed.observations[0]).toMatchObject({
      normative_pct: 82,
      normative_deficit: 30,
      asymmetry_pct: 12,
      compensation_flags: ['trunk_lean'],
      smoothness: 0.9,
      consistency: 0.85,
      confidence: 0.82,
      sample_count: 14,
      calibrated: true,
      note: 'guarded at end-range',
      captured_at: 1_750_000_000_000
    })
  })

  it('serialises posture-scan metric values', () => {
    expect(parsed.observations[2].metric_values).toEqual({ cva: 44, protraction: 12 })
  })

  it('does not add V2 keys to a V1-only observation (extend, not reshape)', () => {
    expect(parsed.observations[1]).toEqual({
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
})
