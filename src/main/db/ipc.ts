/* ============================================================
   Persistence IPC (WS4).
   Opens the SQLite database under userData and registers exactly ONE
   ipcMain.handle per IPC.db* channel, each a 1:1 async wrapper around
   the synchronous repo method (better-sqlite3 is sync; ipcMain.handle
   promisifies the return for the renderer's DbApi).

   Privacy (§12): everything crossing this boundary is structured
   measurement data — never pixels. The exported names initDatabase /
   closeDatabase are FROZEN (called from src/main/index.ts).
   ============================================================ */
import { app, ipcMain } from 'electron'
import { join } from 'path'
import { IPC } from '../../shared/types'
import type { CalibrationState, Observation, PatientInput, Side } from '../../shared/types'
import { createRepo, type DbRepo } from './repo'

let repo: DbRepo | null = null

/** The open repository, or a loud failure if a db call races init/close. */
function getRepo(): DbRepo {
  if (!repo) throw new Error('[db] database not initialised')
  return repo
}

/**
 * Open (and migrate) the database, then register every db:* IPC handler.
 * Call once after app.whenReady() — app.getPath('userData') is stable then.
 */
export function initDatabase(): void {
  repo = createRepo(join(app.getPath('userData'), 'samyak-sutra.db'))

  ipcMain.handle(IPC.dbCreatePatient, async (_e, input: PatientInput) =>
    getRepo().createPatient(input)
  )
  ipcMain.handle(IPC.dbUpdatePatient, async (_e, id: number, patch: Partial<PatientInput>) =>
    getRepo().updatePatient(id, patch)
  )
  ipcMain.handle(IPC.dbListPatients, async (_e, search?: string) => getRepo().listPatients(search))
  ipcMain.handle(IPC.dbGetPatient, async (_e, id: number) => getRepo().getPatient(id))

  ipcMain.handle(IPC.dbCreateSession, async (_e, patientId: number, startedAt: number) =>
    getRepo().createSession(patientId, startedAt)
  )
  ipcMain.handle(
    IPC.dbEndSession,
    async (_e, id: number, endedAt: number, durationMin: number, notes: string) =>
      getRepo().endSession(id, endedAt, durationMin, notes)
  )
  ipcMain.handle(IPC.dbListSessions, async (_e, patientId: number) =>
    getRepo().listSessions(patientId)
  )

  ipcMain.handle(IPC.dbSaveObservation, async (_e, sessionId: number, obs: Observation) =>
    getRepo().saveObservation(sessionId, obs)
  )
  ipcMain.handle(IPC.dbUpdateObservation, async (_e, id: number, patch: Partial<Observation>) =>
    getRepo().updateObservation(id, patch)
  )
  ipcMain.handle(IPC.dbDeleteObservation, async (_e, id: number) =>
    getRepo().deleteObservation(id)
  )
  ipcMain.handle(IPC.dbListObservations, async (_e, sessionId: number) =>
    getRepo().listObservations(sessionId)
  )

  ipcMain.handle(IPC.dbSaveCalibration, async (_e, sessionId: number, cal: CalibrationState) =>
    getRepo().saveCalibration(sessionId, cal)
  )
  ipcMain.handle(IPC.dbGetLatestCalibration, async (_e, patientId: number) =>
    getRepo().getLatestCalibration(patientId)
  )

  ipcMain.handle(
    IPC.dbGetTrend,
    async (_e, patientId: number, movement: string, side: Side | null) =>
      getRepo().getTrend(patientId, movement, side)
  )
}

/** Close the database on app quit (WAL checkpoints on clean close). */
export function closeDatabase(): void {
  repo?.close()
  repo = null
}
