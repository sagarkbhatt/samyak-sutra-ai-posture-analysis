/* ============================================================
   SQLite schema + migrations (WS4).
   Versioned with `PRAGMA user_version`: each entry in MIGRATIONS
   moves the schema from version N to N+1 inside a transaction, so
   a half-applied migration can never be recorded as done. Opening
   an up-to-date database is a no-op.

   Privacy (§12): the schema stores STRUCTURED MEASUREMENTS ONLY —
   angles, flags, notes, JSON metadata. No table holds pixels; the
   only pixel paths out of the app are the explicit doctor-initiated
   export IPC handlers (src/main/exports.ts), which never touch the DB
   beyond an optional snapshot *path*.
   ============================================================ */
import type Database from 'better-sqlite3'

/** One migration step: brings the schema from its index to index+1. */
type Migration = (db: Database.Database) => void

/* ---- v0 → v1: initial schema --------------------------------------------
   Column shapes mirror the shared record types 1:1 (snake_case, Zoho-ready):
   - JSON columns (target_rom, quality_flags, compensation_flags,
     metric_values, calibration) hold serialized typed shapes; repo.ts is the
     single place that round-trips them.
   - Booleans (calibrated) are stored as 0/1 INTEGER.
   - Timestamps are wall-clock ms (INTEGER), matching the shared contracts. */
const v1: Migration = (db) => {
  db.exec(`
    CREATE TABLE patients (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      ref        TEXT    NOT NULL,
      name       TEXT,
      age        INTEGER,
      sex        TEXT CHECK (sex IN ('male', 'female', 'other')),
      created_at INTEGER NOT NULL
    );
    -- Patient lookup is by ref (and name via LIKE); ref is the common key.
    CREATE INDEX idx_patients_ref ON patients (ref);

    CREATE TABLE sessions (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id   INTEGER NOT NULL REFERENCES patients (id) ON DELETE CASCADE,
      started_at   INTEGER NOT NULL,
      ended_at     INTEGER,
      duration_min REAL    NOT NULL DEFAULT 0,
      notes        TEXT    NOT NULL DEFAULT ''
    );
    -- Session history + trend queries scan a patient's sessions in time order.
    CREATE INDEX idx_sessions_patient ON sessions (patient_id, started_at);

    CREATE TABLE observations (
      id                 INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id         INTEGER NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
      region             TEXT    NOT NULL,
      side               TEXT,
      movement           TEXT    NOT NULL,
      plane              TEXT    NOT NULL,
      view_used          TEXT    NOT NULL,
      reps               INTEGER NOT NULL,
      rom_min            REAL    NOT NULL,
      rom_max            REAL    NOT NULL,
      excursion          REAL    NOT NULL,
      target_rom         TEXT    NOT NULL, -- JSON [min, max]
      reliability        TEXT    NOT NULL,
      quality_flags      TEXT    NOT NULL, -- JSON string[]
      posture_value      REAL,
      normative_pct      REAL,
      normative_deficit  REAL,
      asymmetry_pct      REAL,
      compensation_flags TEXT,             -- JSON string[]
      smoothness         REAL,
      consistency        REAL,
      confidence         REAL,
      sample_count       INTEGER,
      calibrated         INTEGER,          -- boolean 0/1
      note               TEXT,
      snapshot_path      TEXT,
      protocol_id        TEXT,
      metric_values      TEXT,             -- JSON Record<string, number>
      captured_at        INTEGER NOT NULL
    );
    CREATE INDEX idx_observations_session ON observations (session_id);
    -- Trend queries filter by movement (+side) before joining to sessions.
    CREATE INDEX idx_observations_movement ON observations (movement, side);

    CREATE TABLE calibrations (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id  INTEGER NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
      calibration TEXT    NOT NULL, -- JSON CalibrationState
      created_at  INTEGER NOT NULL
    );
    -- "Latest calibration for patient" walks session_id → created_at.
    CREATE INDEX idx_calibrations_session ON calibrations (session_id, created_at);
  `)
}

/** Ordered migration chain; MIGRATIONS.length is the current schema version. */
const MIGRATIONS: Migration[] = [v1]

export const SCHEMA_VERSION = MIGRATIONS.length

/**
 * Configure connection pragmas and bring the schema up to SCHEMA_VERSION.
 * Idempotent — safe to call on every open.
 * - WAL: readers never block the (single) writer; survives crashes better.
 * - foreign_keys ON: SQLite defaults this OFF per-connection; our cascades
 *   (patient → sessions → observations/calibrations) depend on it.
 */
export function migrate(db: Database.Database): void {
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  const current = db.pragma('user_version', { simple: true }) as number
  for (let v = current; v < MIGRATIONS.length; v++) {
    // Transaction per step: user_version only advances when the step commits.
    db.transaction(() => {
      MIGRATIONS[v](db)
      db.pragma(`user_version = ${v + 1}`)
    })()
  }
}
