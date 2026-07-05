import { describe, expect, it } from 'vitest'
import type { Observation, PatientRecord, SessionState, TrendPoint } from '../../../shared/types'
import { computeAsymmetryPairs, generateNarrative, normativeDeficit, normativePct } from '../narrative'

/** Base observation factory (V1-shape defaults, V2 fields opt-in). */
function obs(patch: Partial<Observation>): Observation {
  return {
    region: 'knee',
    side: 'right',
    movement: 'Flexion / Extension',
    plane: 'sagittal',
    view_used: 'side',
    reps: 3,
    rom_min: 0,
    rom_max: 90,
    excursion: 90,
    target_rom: [0, 135],
    reliability: 'high',
    quality_flags: [],
    ...patch
  }
}

const kneeRight = obs({ side: 'right', excursion: 90, rom_max: 90, normative_pct: 67, normative_deficit: 45 })
const kneeLeft = obs({ side: 'left', excursion: 55, rom_max: 55 })
const shoulderAbduction = obs({
  region: 'shoulder',
  side: 'right',
  movement: 'Abduction',
  plane: 'frontal',
  view_used: 'front',
  excursion: 170,
  rom_max: 170,
  target_rom: [0, 180],
  compensation_flags: ['trunk_lean'],
  confidence: 0.35
})

const patient: PatientRecord = {
  id: 1,
  ref: 'AB-01',
  name: 'A. Bhatt',
  age: 41,
  sex: 'male',
  created_at: 0
}

const session: SessionState = {
  status: 'ended',
  startedAt: new Date(2026, 6, 4, 10, 0, 0).getTime(),
  durationMin: 18,
  observations: [kneeRight, kneeLeft, shoulderAbduction],
  notes: 'Continue home program.',
  patientRef: 'AB-01'
}

const trends: Record<string, TrendPoint[]> = {
  'Flexion / Extension': [
    { session_id: 1, started_at: 1000, rom_min: 0, rom_max: 75, excursion: 75, normative_pct: 56 },
    { session_id: 2, started_at: 2000, rom_min: 0, rom_max: 90, excursion: 90, normative_pct: 67 }
  ],
  Abduction: [
    { session_id: 2, started_at: 2000, rom_min: 0, rom_max: 170, excursion: 170, normative_pct: 94 }
  ]
}

describe('normativePct / normativeDeficit', () => {
  it('prefer analytics-provided values', () => {
    expect(normativePct(kneeRight)).toBe(67)
    expect(normativeDeficit(kneeRight)).toBe(45)
  })

  it('fall back to excursion vs target max', () => {
    expect(normativePct(kneeLeft)).toBeCloseTo((55 / 135) * 100, 5)
    expect(normativeDeficit(kneeLeft)).toBe(80)
  })

  it('return null when not derivable', () => {
    const empty = obs({ excursion: 0, normative_pct: undefined })
    expect(normativePct(empty)).toBeNull()
    expect(normativeDeficit(empty)).toBeNull()
  })
})

describe('computeAsymmetryPairs', () => {
  it('pairs left/right captures of the same movement and computes the index', () => {
    const pairs = computeAsymmetryPairs(session.observations)
    expect(pairs).toHaveLength(1)
    expect(pairs[0].movement).toBe('Flexion / Extension')
    expect(pairs[0].asymmetryPct).toBeCloseTo(((90 - 55) / 90) * 100, 5)
    expect(pairs[0].weakerSide).toBe('left')
  })

  it('ignores unpaired and non-lateral observations', () => {
    expect(computeAsymmetryPairs([kneeRight, shoulderAbduction])).toHaveLength(0)
  })

  it('honours an analytics-provided asymmetry_pct', () => {
    const l = obs({ side: 'left', excursion: 80, asymmetry_pct: -12 })
    const r = obs({ side: 'right', excursion: 90 })
    expect(computeAsymmetryPairs([l, r])[0].asymmetryPct).toBe(12)
  })
})

describe('generateNarrative', () => {
  const paragraphs = generateNarrative(session, patient, trends)
  const text = paragraphs.join('\n')

  it('introduces the patient with demographics and session framing', () => {
    expect(text).toContain('A. Bhatt (41 y, male)')
    expect(text).toContain('2026-07-04')
    expect(text).toContain('3 observations')
    expect(text).toContain('18 min')
  })

  it('reports ROM deficits vs the norm with % and deficit degrees', () => {
    expect(text).toContain('Range-of-motion deficits:')
    expect(text).toContain('Right Flexion / Extension reached 90° of excursion — 67% of the expected range (45° deficit).')
    expect(text).toContain('Left Flexion / Extension')
  })

  it('reports the notable left/right asymmetry with both sides', () => {
    expect(text).toContain('Notable left/right asymmetry:')
    expect(text).toContain('Flexion / Extension differs by 39% between sides (left 55°, right 90°; weaker side left).')
  })

  it('reports compensation flags in plain language', () => {
    expect(text).toContain('Compensatory patterns observed: trunk lean (during Right Abduction).')
  })

  it('flags low-confidence captures', () => {
    expect(text).toContain('Interpret with care:')
    expect(text).toContain('1 capture had low confidence (Right Abduction)')
  })

  it('describes trends only for movements with >= 2 points', () => {
    expect(text).toContain('Flexion / Extension excursion improved by 15° across 2 sessions (75° → 90°).')
    expect(text).not.toContain('Abduction excursion')
  })

  it('falls back to the session patientRef when no patient record exists', () => {
    const t = generateNarrative(session, null).join('\n')
    expect(t).toContain('patient AB-01')
  })

  it('states when nothing was captured', () => {
    const empty: SessionState = { ...session, observations: [] }
    expect(generateNarrative(empty, patient).join('\n')).toContain('No movements were captured')
  })

  it('praises full range when no deficits exist', () => {
    const good: SessionState = {
      ...session,
      observations: [obs({ excursion: 130, rom_max: 130, normative_pct: 96, normative_deficit: 5 })]
    }
    expect(generateNarrative(good, patient).join('\n')).toContain(
      'All measured movements reached at least 90% of their expected range.'
    )
  })
})
