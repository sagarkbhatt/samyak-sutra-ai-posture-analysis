/* ============================================================
   Typed better-sqlite3 repository (WS4).
   Synchronous implementations of every DbApi method's semantics —
   same names and arguments; the IPC layer (db/ipc.ts) wraps them in
   promises. This module is deliberately ELECTRON-FREE so unit tests
   can exercise it against ':memory:' under plain Node.

   JSON round-trip policy (single source of truth for the column ↔
   type mapping):
   - target_rom / quality_flags / compensation_flags / metric_values /
     calibration are stored as JSON text and parsed back to their
     typed shapes.
   - Booleans (calibrated) are stored as 0/1.
   - Optional Observation fields stored as NULL are OMITTED from the
     read-back record (JS `undefined`), so an untouched observation
     round-trips deep-equal. An input that explicitly passes `null`
     for a `number | null` field therefore reads back as absent —
     identical `?? null` semantics for consumers.
   ============================================================ */
import Database from 'better-sqlite3'
import type {
  AnatomicalPlane,
  CalibrationRecord,
  CalibrationState,
  Observation,
  ObservationRecord,
  PatientInput,
  PatientRecord,
  Region,
  Reliability,
  SessionRecord,
  Sex,
  Side,
  TrendPoint,
  ViewKind
} from '../../shared/types'
import { migrate } from './schema'

/* ---------- Synchronous repository surface ---------- */

/** DbApi with the promises stripped (plus close()); see shared/types.ts. */
export interface DbRepo {
  createPatient(input: PatientInput): PatientRecord
  updatePatient(id: number, patch: Partial<PatientInput>): PatientRecord
  listPatients(search?: string): PatientRecord[]
  getPatient(id: number): PatientRecord | null

  createSession(patientId: number, startedAt: number): SessionRecord
  endSession(id: number, endedAt: number, durationMin: number, notes: string): void
  listSessions(patientId: number): SessionRecord[]

  saveObservation(sessionId: number, obs: Observation): ObservationRecord
  updateObservation(id: number, patch: Partial<Observation>): void
  deleteObservation(id: number): void
  listObservations(sessionId: number): ObservationRecord[]

  saveCalibration(sessionId: number, cal: CalibrationState): number
  getLatestCalibration(patientId: number): CalibrationRecord | null

  getTrend(patientId: number, movement: string, side: Side | null): TrendPoint[]

  /** Close the underlying connection (idempotent at the caller's level). */
  close(): void
}

/* ---------- Raw row shapes (what better-sqlite3 hands back) ---------- */

interface PatientRow {
  id: number
  ref: string
  name: string | null
  age: number | null
  sex: string | null
  created_at: number
}

interface SessionRow {
  id: number
  patient_id: number
  started_at: number
  ended_at: number | null
  duration_min: number
  notes: string
}

interface ObservationRow {
  id: number
  session_id: number
  region: string
  side: string | null
  movement: string
  plane: string
  view_used: string
  reps: number
  rom_min: number
  rom_max: number
  excursion: number
  target_rom: string
  reliability: string
  quality_flags: string
  posture_value: number | null
  normative_pct: number | null
  normative_deficit: number | null
  asymmetry_pct: number | null
  compensation_flags: string | null
  smoothness: number | null
  consistency: number | null
  confidence: number | null
  sample_count: number | null
  calibrated: number | null
  note: string | null
  snapshot_path: string | null
  protocol_id: string | null
  metric_values: string | null
  captured_at: number
}

interface CalibrationRow {
  id: number
  session_id: number
  calibration: string
  created_at: number
}

interface TrendRow {
  session_id: number
  started_at: number
  rom_min: number
  rom_max: number
  excursion: number
  normative_pct: number | null
  captured_at: number
}

/* ---------- Row ↔ record mapping ---------- */

function rowToPatient(r: PatientRow): PatientRecord {
  return {
    id: r.id,
    ref: r.ref,
    name: r.name,
    age: r.age,
    sex: r.sex as Sex | null,
    created_at: r.created_at
  }
}

function rowToObservation(r: ObservationRow): ObservationRecord {
  const rec: ObservationRecord = {
    id: r.id,
    session_id: r.session_id,
    region: r.region as Region,
    side: r.side as Side | null,
    movement: r.movement,
    plane: r.plane as AnatomicalPlane,
    view_used: r.view_used as ViewKind,
    reps: r.reps,
    rom_min: r.rom_min,
    rom_max: r.rom_max,
    excursion: r.excursion,
    target_rom: JSON.parse(r.target_rom) as [number, number],
    reliability: r.reliability as Reliability,
    quality_flags: JSON.parse(r.quality_flags) as string[],
    captured_at: r.captured_at
  }
  // Optional fields: NULL column → key omitted (see policy in the banner).
  if (r.posture_value !== null) rec.posture_value = r.posture_value
  if (r.normative_pct !== null) rec.normative_pct = r.normative_pct
  if (r.normative_deficit !== null) rec.normative_deficit = r.normative_deficit
  if (r.asymmetry_pct !== null) rec.asymmetry_pct = r.asymmetry_pct
  if (r.compensation_flags !== null) {
    rec.compensation_flags = JSON.parse(r.compensation_flags) as string[]
  }
  if (r.smoothness !== null) rec.smoothness = r.smoothness
  if (r.consistency !== null) rec.consistency = r.consistency
  if (r.confidence !== null) rec.confidence = r.confidence
  if (r.sample_count !== null) rec.sample_count = r.sample_count
  if (r.calibrated !== null) rec.calibrated = r.calibrated === 1
  if (r.note !== null) rec.note = r.note
  if (r.snapshot_path !== null) rec.snapshot_path = r.snapshot_path
  if (r.protocol_id !== null) rec.protocol_id = r.protocol_id
  if (r.metric_values !== null) {
    rec.metric_values = JSON.parse(r.metric_values) as Record<string, number>
  }
  return rec
}

/**
 * Serialize one Observation field to its SQLite value. Shared by INSERT
 * (all columns) and dynamic UPDATE (only patched columns) so the two paths
 * can never disagree on encoding.
 */
function encodeObsField(key: keyof Observation, value: Observation[keyof Observation]): unknown {
  if (value === undefined || value === null) return null
  switch (key) {
    case 'target_rom':
    case 'quality_flags':
    case 'compensation_flags':
    case 'metric_values':
      return JSON.stringify(value)
    case 'calibrated':
      return value ? 1 : 0
    default:
      return value
  }
}

/** Every persistable Observation field, in column order (spec §D-store). */
const OBS_FIELDS = [
  'region',
  'side',
  'movement',
  'plane',
  'view_used',
  'reps',
  'rom_min',
  'rom_max',
  'excursion',
  'target_rom',
  'reliability',
  'quality_flags',
  'posture_value',
  'normative_pct',
  'normative_deficit',
  'asymmetry_pct',
  'compensation_flags',
  'smoothness',
  'consistency',
  'confidence',
  'sample_count',
  'calibrated',
  'note',
  'snapshot_path',
  'protocol_id',
  'metric_values',
  'captured_at'
] as const satisfies readonly (keyof Observation)[]

/* ---------- Repository factory ---------- */

/**
 * Open (creating if absent) the SQLite database at `dbPath`, migrate it to
 * the current schema version, and return the typed repository.
 *
 * @param options Pass-through better-sqlite3 options. Used by unit tests to
 *   supply `nativeBinding` (the app runs the Electron-ABI binary; vitest runs
 *   under plain Node and needs the Node-ABI build). Production callers omit it.
 */
export function createRepo(dbPath: string, options?: Database.Options): DbRepo {
  const db = new Database(dbPath, options)
  migrate(db)

  /* ---- prepared statements (hot paths, compiled once) ---- */

  const insertPatient = db.prepare<[string, string | null, number | null, string | null, number]>(
    'INSERT INTO patients (ref, name, age, sex, created_at) VALUES (?, ?, ?, ?, ?)'
  )
  const selectPatient = db.prepare<[number], PatientRow>('SELECT * FROM patients WHERE id = ?')
  const selectPatients = db.prepare<[], PatientRow>(
    'SELECT * FROM patients ORDER BY created_at DESC, id DESC'
  )
  const searchPatients = db.prepare<[string, string], PatientRow>(
    `SELECT * FROM patients
      WHERE ref LIKE ? OR name LIKE ?
      ORDER BY created_at DESC, id DESC`
  )

  const insertSession = db.prepare<[number, number]>(
    'INSERT INTO sessions (patient_id, started_at) VALUES (?, ?)'
  )
  const selectSession = db.prepare<[number], SessionRow>('SELECT * FROM sessions WHERE id = ?')
  const updateSessionEnd = db.prepare<[number, number, string, number]>(
    'UPDATE sessions SET ended_at = ?, duration_min = ?, notes = ? WHERE id = ?'
  )
  const selectSessions = db.prepare<[number], SessionRow>(
    'SELECT * FROM sessions WHERE patient_id = ? ORDER BY started_at ASC, id ASC'
  )

  const insertObservation = db.prepare(
    `INSERT INTO observations (session_id, ${OBS_FIELDS.join(', ')})
     VALUES (?, ${OBS_FIELDS.map(() => '?').join(', ')})`
  )
  const selectObservation = db.prepare<[number], ObservationRow>(
    'SELECT * FROM observations WHERE id = ?'
  )
  const deleteObservationStmt = db.prepare<[number]>('DELETE FROM observations WHERE id = ?')
  const selectObservations = db.prepare<[number], ObservationRow>(
    'SELECT * FROM observations WHERE session_id = ? ORDER BY captured_at ASC, id ASC'
  )

  const insertCalibration = db.prepare<[number, string, number]>(
    'INSERT INTO calibrations (session_id, calibration, created_at) VALUES (?, ?, ?)'
  )
  const selectLatestCalibration = db.prepare<[number], CalibrationRow>(
    `SELECT c.* FROM calibrations c
      JOIN sessions s ON s.id = c.session_id
     WHERE s.patient_id = ?
     ORDER BY c.created_at DESC, c.id DESC
     LIMIT 1`
  )

  // Trend: observations joined to their session for the patient + movement,
  // side matched exactly (NULL param matches only centre-line NULL rows —
  // merging left/right into one curve would misstate a lateral deficit).
  const selectTrendRows = db.prepare<[number, string, string | null, string | null], TrendRow>(
    `SELECT o.session_id, s.started_at, o.rom_min, o.rom_max, o.excursion,
            o.normative_pct, o.captured_at
       FROM observations o
       JOIN sessions s ON s.id = o.session_id
      WHERE s.patient_id = ?
        AND o.movement = ?
        AND ((? IS NULL AND o.side IS NULL) OR o.side = ?)
      ORDER BY s.started_at ASC, s.id ASC, o.captured_at ASC, o.id ASC`
  )

  /* ---- helpers ---- */

  const getPatientOrThrow = (id: number): PatientRecord => {
    const row = selectPatient.get(id)
    if (!row) throw new Error(`[db] patient ${id} not found`)
    return rowToPatient(row)
  }

  return {
    /* ---- patients ---- */

    createPatient(input) {
      const createdAt = Date.now()
      const res = insertPatient.run(
        input.ref,
        input.name ?? null,
        input.age ?? null,
        input.sex ?? null,
        createdAt
      )
      return getPatientOrThrow(Number(res.lastInsertRowid))
    },

    updatePatient(id, patch) {
      // Dynamic SET from the provided keys only; undefined values are treated
      // as "not provided" (Partial semantics), explicit null clears the field.
      const sets: string[] = []
      const params: unknown[] = []
      for (const key of ['ref', 'name', 'age', 'sex'] as const) {
        if (patch[key] !== undefined) {
          sets.push(`${key} = ?`)
          params.push(patch[key])
        }
      }
      if (sets.length > 0) {
        db.prepare(`UPDATE patients SET ${sets.join(', ')} WHERE id = ?`).run(...params, id)
      }
      return getPatientOrThrow(id)
    },

    listPatients(search) {
      const trimmed = search?.trim()
      const rows = trimmed
        ? searchPatients.all(`%${trimmed}%`, `%${trimmed}%`)
        : selectPatients.all()
      return rows.map(rowToPatient)
    },

    getPatient(id) {
      const row = selectPatient.get(id)
      return row ? rowToPatient(row) : null
    },

    /* ---- sessions ---- */

    createSession(patientId, startedAt) {
      const res = insertSession.run(patientId, startedAt)
      const row = selectSession.get(Number(res.lastInsertRowid))
      if (!row) throw new Error('[db] createSession: insert did not persist')
      return row
    },

    endSession(id, endedAt, durationMin, notes) {
      const res = updateSessionEnd.run(endedAt, durationMin, notes, id)
      if (res.changes === 0) throw new Error(`[db] session ${id} not found`)
    },

    listSessions(patientId) {
      return selectSessions.all(patientId)
    },

    /* ---- observations ---- */

    saveObservation(sessionId, obs) {
      // captured_at is required on the stored record; default to "now" when
      // the capture pipeline did not stamp one.
      const stamped: Observation = { ...obs, captured_at: obs.captured_at ?? Date.now() }
      const res = insertObservation.run(
        sessionId,
        ...OBS_FIELDS.map((key) => encodeObsField(key, stamped[key]))
      )
      const row = selectObservation.get(Number(res.lastInsertRowid))
      if (!row) throw new Error('[db] saveObservation: insert did not persist')
      return rowToObservation(row)
    },

    updateObservation(id, patch) {
      const sets: string[] = []
      const params: unknown[] = []
      for (const key of OBS_FIELDS) {
        if (patch[key] !== undefined) {
          sets.push(`${key} = ?`)
          params.push(encodeObsField(key, patch[key]))
        }
      }
      if (sets.length === 0) return
      const res = db
        .prepare(`UPDATE observations SET ${sets.join(', ')} WHERE id = ?`)
        .run(...params, id)
      if (res.changes === 0) throw new Error(`[db] observation ${id} not found`)
    },

    deleteObservation(id) {
      deleteObservationStmt.run(id)
    },

    listObservations(sessionId) {
      return selectObservations.all(sessionId).map(rowToObservation)
    },

    /* ---- calibrations ---- */

    saveCalibration(sessionId, cal) {
      const res = insertCalibration.run(sessionId, JSON.stringify(cal), Date.now())
      return Number(res.lastInsertRowid)
    },

    getLatestCalibration(patientId) {
      const row = selectLatestCalibration.get(patientId)
      if (!row) return null
      return {
        id: row.id,
        session_id: row.session_id,
        calibration: JSON.parse(row.calibration) as CalibrationState,
        created_at: row.created_at
      }
    },

    /* ---- trend ---- */

    getTrend(patientId, movement, side) {
      // One point per session: multiple captures of the same movement in a
      // session (pre/post, best-of-3) collapse to the BEST attempt — max
      // excursion, latest capture on ties — so the trend reflects capacity,
      // not capture count. Rows arrive ordered by session started_at.
      const rows = selectTrendRows.all(patientId, movement, side, side)
      const points: TrendPoint[] = []
      const bySession = new Map<number, TrendRow>()
      for (const row of rows) {
        const best = bySession.get(row.session_id)
        if (
          !best ||
          row.excursion > best.excursion ||
          (row.excursion === best.excursion && row.captured_at >= best.captured_at)
        ) {
          bySession.set(row.session_id, row)
        }
      }
      for (const row of rows) {
        const best = bySession.get(row.session_id)
        if (best === row) {
          points.push({
            session_id: row.session_id,
            started_at: row.started_at,
            rom_min: row.rom_min,
            rom_max: row.rom_max,
            excursion: row.excursion,
            normative_pct: row.normative_pct
          })
        }
      }
      return points
    },

    close() {
      db.close()
    }
  }
}
