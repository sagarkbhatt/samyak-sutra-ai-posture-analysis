/* ============================================================
   Repository round-trip tests (WS4) — better-sqlite3 against
   ':memory:', no Electron. Verifies the JSON columns come back as
   the exact typed shapes, DbApi semantics (update/delete, latest
   calibration, cross-session trend), and the migration pragmas.

   Native binding note: node_modules holds the ELECTRON-ABI binary
   (build/Release, used by the app). Vitest runs under plain Node, so
   these tests pass the Node-ABI build (build-node/, compiled once via
   node-gyp) through createRepo's pass-through options. If that binary
   is missing (fresh npm install rebuilds for the installer's Node),
   we fall back to the default resolution.
   ============================================================ */
import { existsSync } from 'fs'
import { dirname, resolve } from 'path'
import { fileURLToPath } from 'url'
import { describe, expect, it } from 'vitest'
import type { CalibrationState, Observation } from '../../../shared/types'
import { createRepo, type DbRepo } from '../repo'

const NODE_BINDING = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../node_modules/better-sqlite3/build-node/better_sqlite3.node'
)

/** Fresh in-memory repo per test — no shared state, no files on disk. */
function openRepo(): DbRepo {
  return createRepo(':memory:', existsSync(NODE_BINDING) ? { nativeBinding: NODE_BINDING } : {})
}

/* ---------- fixtures ---------- */

/** A fully-populated V2 observation exercising every JSON/optional column. */
const fullObservation: Observation = {
  region: 'shoulder',
  side: 'left',
  movement: 'shoulder_abduction',
  plane: 'frontal',
  view_used: 'front',
  reps: 3,
  rom_min: 4.5,
  rom_max: 156.25,
  excursion: 151.75,
  target_rom: [0, 180],
  reliability: 'high',
  quality_flags: ['low_visibility_elbow'],
  posture_value: 12.5,
  captured_at: 1_750_000_000_000,
  normative_pct: 87.5,
  normative_deficit: 23.75,
  asymmetry_pct: 6.2,
  compensation_flags: ['trunk_lean', 'shoulder_hike'],
  smoothness: 0.91,
  consistency: 0.88,
  confidence: 0.95,
  sample_count: 42,
  calibrated: true,
  note: 'Pain reported past 140°.',
  snapshot_path: '/tmp/snap-001.png',
  protocol_id: 'shoulder_workup',
  metric_values: { cva: 48.2, shoulder_level: 2.1 }
}

/** The minimal legal observation — every optional field absent. */
const minimalObservation: Observation = {
  region: 'trunk',
  side: null,
  movement: 'trunk_flexion',
  plane: 'sagittal',
  view_used: 'side',
  reps: 1,
  rom_min: 0,
  rom_max: 80,
  excursion: 80,
  target_rom: [0, 90],
  reliability: 'medium',
  quality_flags: []
}

const calibration: CalibrationState = {
  neutral: {
    anglesById: { shoulder_abduction: 4.2, neck_flexion: -1.5 },
    postureBaseline: { cva: 51.3, shoulderLevel: 1.2 },
    capturedAt: 1_750_000_100_000,
    confidence: 0.93
  },
  scale: {
    metersPerWorldUnit: 0.98,
    biacromialM: 0.39,
    confidence: 0.8,
    method: 'anthropometric'
  },
  camera: { tiltDeg: -4.5, heightRatio: 0.62, confidence: 0.7 },
  reference: { front: null, side: null, dominantSide: 'right' },
  calibrated: true,
  createdAt: 1_750_000_100_500
}

/* ---------- patients ---------- */

describe('patients', () => {
  it('creates and reads back a full patient record', () => {
    const repo = openRepo()
    const created = repo.createPatient({ ref: 'PT-001', name: 'A. Sharma', age: 46, sex: 'female' })

    expect(created.id).toBeGreaterThan(0)
    expect(created.created_at).toBeGreaterThan(0)
    expect(created).toMatchObject({ ref: 'PT-001', name: 'A. Sharma', age: 46, sex: 'female' })
    expect(repo.getPatient(created.id)).toEqual(created)
    repo.close()
  })

  it('stores omitted demographics as null', () => {
    const repo = openRepo()
    const created = repo.createPatient({ ref: 'PT-002' })
    expect(created.name).toBeNull()
    expect(created.age).toBeNull()
    expect(created.sex).toBeNull()
    repo.close()
  })

  it('updates only the patched fields', () => {
    const repo = openRepo()
    const created = repo.createPatient({ ref: 'PT-003', name: 'B. Rao', age: 30, sex: 'male' })
    const updated = repo.updatePatient(created.id, { age: 31, name: null })

    expect(updated).toEqual({ ...created, age: 31, name: null })
    repo.close()
  })

  it('lists newest-first and searches ref + name case-blind on LIKE', () => {
    const repo = openRepo()
    const a = repo.createPatient({ ref: 'PT-100', name: 'Asha Patel' })
    const b = repo.createPatient({ ref: 'PT-200', name: 'Vikram Singh' })

    const all = repo.listPatients()
    expect(all.map((p) => p.id)).toEqual([b.id, a.id]) // created_at DESC, id DESC

    expect(repo.listPatients('PT-2').map((p) => p.id)).toEqual([b.id])
    expect(repo.listPatients('asha').map((p) => p.id)).toEqual([a.id])
    expect(repo.listPatients('nobody')).toEqual([])
    repo.close()
  })

  it('returns null for a missing patient', () => {
    const repo = openRepo()
    expect(repo.getPatient(999)).toBeNull()
    repo.close()
  })
})

/* ---------- sessions ---------- */

describe('sessions', () => {
  it('creates, ends and lists sessions in start order', () => {
    const repo = openRepo()
    const patient = repo.createPatient({ ref: 'PT-010' })

    const s1 = repo.createSession(patient.id, 1_000)
    const s2 = repo.createSession(patient.id, 2_000)
    expect(s1).toEqual({
      id: s1.id,
      patient_id: patient.id,
      started_at: 1_000,
      ended_at: null,
      duration_min: 0,
      notes: ''
    })

    repo.endSession(s1.id, 1_900, 15, 'Good effort today.')
    const sessions = repo.listSessions(patient.id)
    expect(sessions.map((s) => s.id)).toEqual([s1.id, s2.id])
    expect(sessions[0]).toEqual({
      ...s1,
      ended_at: 1_900,
      duration_min: 15,
      notes: 'Good effort today.'
    })
    repo.close()
  })

  it('throws when ending a missing session', () => {
    const repo = openRepo()
    expect(() => repo.endSession(42, 1, 1, '')).toThrow(/not found/)
    repo.close()
  })
})

/* ---------- observations ---------- */

describe('observations', () => {
  function repoWithSession(): { repo: DbRepo; sessionId: number } {
    const repo = openRepo()
    const patient = repo.createPatient({ ref: 'PT-020' })
    const session = repo.createSession(patient.id, Date.now())
    return { repo, sessionId: session.id }
  }

  it('round-trips a fully-populated V2 observation deep-equal', () => {
    const { repo, sessionId } = repoWithSession()
    const saved = repo.saveObservation(sessionId, fullObservation)

    // Exactly the input plus identity — every JSON column back as its shape.
    expect(saved).toEqual({ ...fullObservation, id: saved.id, session_id: sessionId })
    expect(repo.listObservations(sessionId)).toEqual([saved])
    repo.close()
  })

  it('round-trips a minimal observation without inventing keys, stamping captured_at', () => {
    const { repo, sessionId } = repoWithSession()
    const before = Date.now()
    const saved = repo.saveObservation(sessionId, minimalObservation)

    // NULL optional columns are omitted (not null-filled) on read-back.
    expect(saved).toEqual({
      ...minimalObservation,
      id: saved.id,
      session_id: sessionId,
      captured_at: saved.captured_at
    })
    expect(saved.captured_at).toBeGreaterThanOrEqual(before)
    expect(Object.keys(saved)).not.toContain('normative_pct')
    expect(Object.keys(saved)).not.toContain('calibrated')
    repo.close()
  })

  it('updates a patch (including JSON + boolean fields) in place', () => {
    const { repo, sessionId } = repoWithSession()
    const saved = repo.saveObservation(sessionId, fullObservation)

    repo.updateObservation(saved.id, {
      note: 'Re-measured after warm-up.',
      rom_max: 162,
      excursion: 157.5,
      quality_flags: [],
      calibrated: false,
      compensation_flags: ['trunk_lean']
    })

    const [read] = repo.listObservations(sessionId)
    expect(read).toEqual({
      ...saved,
      note: 'Re-measured after warm-up.',
      rom_max: 162,
      excursion: 157.5,
      quality_flags: [],
      calibrated: false,
      compensation_flags: ['trunk_lean']
    })
    repo.close()
  })

  it('deletes an observation and throws on updating a missing one', () => {
    const { repo, sessionId } = repoWithSession()
    const saved = repo.saveObservation(sessionId, minimalObservation)

    repo.deleteObservation(saved.id)
    expect(repo.listObservations(sessionId)).toEqual([])
    expect(() => repo.updateObservation(saved.id, { note: 'x' })).toThrow(/not found/)
    repo.close()
  })

  it('lists observations in capture order', () => {
    const { repo, sessionId } = repoWithSession()
    const late = repo.saveObservation(sessionId, { ...minimalObservation, captured_at: 2_000 })
    const early = repo.saveObservation(sessionId, { ...minimalObservation, captured_at: 1_000 })

    expect(repo.listObservations(sessionId).map((o) => o.id)).toEqual([early.id, late.id])
    repo.close()
  })
})

/* ---------- calibrations ---------- */

describe('calibrations', () => {
  it('saves and returns the latest calibration for a patient, JSON intact', () => {
    const repo = openRepo()
    const patient = repo.createPatient({ ref: 'PT-030' })
    const s1 = repo.createSession(patient.id, 1_000)
    const s2 = repo.createSession(patient.id, 2_000)

    const firstId = repo.saveCalibration(s1.id, calibration)
    expect(firstId).toBeGreaterThan(0)

    const recalibrated: CalibrationState = { ...calibration, createdAt: 1_750_000_200_000 }
    const secondId = repo.saveCalibration(s2.id, recalibrated)

    const latest = repo.getLatestCalibration(patient.id)
    expect(latest).not.toBeNull()
    expect(latest?.id).toBe(secondId)
    expect(latest?.session_id).toBe(s2.id)
    expect(latest?.calibration).toEqual(recalibrated) // deep JSON round-trip
    repo.close()
  })

  it('does not leak calibrations across patients', () => {
    const repo = openRepo()
    const withCal = repo.createPatient({ ref: 'PT-031' })
    const without = repo.createPatient({ ref: 'PT-032' })
    const session = repo.createSession(withCal.id, 1_000)
    repo.saveCalibration(session.id, calibration)

    expect(repo.getLatestCalibration(without.id)).toBeNull()
    repo.close()
  })
})

/* ---------- trend ---------- */

describe('getTrend', () => {
  it('returns one best-attempt point per session, ordered by started_at', () => {
    const repo = openRepo()
    const patient = repo.createPatient({ ref: 'PT-040' })
    // Insert the later session first to prove ordering comes from started_at.
    const s2 = repo.createSession(patient.id, 2_000)
    const s1 = repo.createSession(patient.id, 1_000)

    const base = { ...fullObservation, normative_pct: 80 }
    // Session 1: two attempts — the larger excursion must win.
    repo.saveObservation(s1.id, { ...base, rom_max: 120, excursion: 115, captured_at: 1_100 })
    repo.saveObservation(s1.id, { ...base, rom_max: 130, excursion: 125, captured_at: 1_200 })
    // Session 2: single improved attempt.
    repo.saveObservation(s2.id, {
      ...base,
      rom_max: 150,
      excursion: 145,
      normative_pct: 92,
      captured_at: 2_100
    })
    // Noise that must be filtered out: other side, other movement.
    repo.saveObservation(s2.id, { ...base, side: 'right', excursion: 999, captured_at: 2_200 })
    repo.saveObservation(s2.id, {
      ...base,
      movement: 'shoulder_flexion',
      excursion: 999,
      captured_at: 2_300
    })

    expect(repo.getTrend(patient.id, 'shoulder_abduction', 'left')).toEqual([
      {
        session_id: s1.id,
        started_at: 1_000,
        rom_min: base.rom_min,
        rom_max: 130,
        excursion: 125,
        normative_pct: 80
      },
      {
        session_id: s2.id,
        started_at: 2_000,
        rom_min: base.rom_min,
        rom_max: 150,
        excursion: 145,
        normative_pct: 92
      }
    ])
    repo.close()
  })

  it('side=null matches only centre-line (side IS NULL) observations', () => {
    const repo = openRepo()
    const patient = repo.createPatient({ ref: 'PT-041' })
    const session = repo.createSession(patient.id, 1_000)

    repo.saveObservation(session.id, { ...minimalObservation, captured_at: 1_100 })
    repo.saveObservation(session.id, {
      ...minimalObservation,
      side: 'left',
      excursion: 999,
      captured_at: 1_200
    })

    const points = repo.getTrend(patient.id, 'trunk_flexion', null)
    expect(points).toHaveLength(1)
    expect(points[0]?.excursion).toBe(minimalObservation.excursion)
    // normative_pct absent on the observation → null on the trend point.
    expect(points[0]?.normative_pct).toBeNull()
    repo.close()
  })

  it('scopes the trend to the requested patient', () => {
    const repo = openRepo()
    const target = repo.createPatient({ ref: 'PT-042' })
    const other = repo.createPatient({ ref: 'PT-043' })
    const otherSession = repo.createSession(other.id, 1_000)
    repo.saveObservation(otherSession.id, fullObservation)

    expect(repo.getTrend(target.id, 'shoulder_abduction', 'left')).toEqual([])
    repo.close()
  })
})
