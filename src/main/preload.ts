/* Preload — exposes the typed `window.api` bridge (owned by WS4/main).
   Every method is a thin ipcRenderer wrapper around a channel in the shared
   `IPC` map; main registers the matching handler (ipc.ts / db/). */
import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type DbApi, type RendererApi } from '../shared/types'

const db: DbApi = {
  createPatient: (input) => ipcRenderer.invoke(IPC.dbCreatePatient, input),
  updatePatient: (id, patch) => ipcRenderer.invoke(IPC.dbUpdatePatient, id, patch),
  listPatients: (search) => ipcRenderer.invoke(IPC.dbListPatients, search),
  getPatient: (id) => ipcRenderer.invoke(IPC.dbGetPatient, id),
  createSession: (patientId, startedAt) => ipcRenderer.invoke(IPC.dbCreateSession, patientId, startedAt),
  endSession: (id, endedAt, durationMin, notes) =>
    ipcRenderer.invoke(IPC.dbEndSession, id, endedAt, durationMin, notes),
  listSessions: (patientId) => ipcRenderer.invoke(IPC.dbListSessions, patientId),
  saveObservation: (sessionId, obs) => ipcRenderer.invoke(IPC.dbSaveObservation, sessionId, obs),
  updateObservation: (id, patch) => ipcRenderer.invoke(IPC.dbUpdateObservation, id, patch),
  deleteObservation: (id) => ipcRenderer.invoke(IPC.dbDeleteObservation, id),
  listObservations: (sessionId) => ipcRenderer.invoke(IPC.dbListObservations, sessionId),
  saveCalibration: (sessionId, cal) => ipcRenderer.invoke(IPC.dbSaveCalibration, sessionId, cal),
  getLatestCalibration: (patientId) => ipcRenderer.invoke(IPC.dbGetLatestCalibration, patientId),
  getTrend: (patientId, movement, side) =>
    ipcRenderer.invoke(IPC.dbGetTrend, patientId, movement, side)
}

const api: RendererApi = {
  listSources: () => ipcRenderer.invoke(IPC.listSources),
  getPermissionStatus: () => ipcRenderer.invoke(IPC.permissionStatus),
  openPrivacySettings: () => ipcRenderer.invoke(IPC.openPrivacySettings),
  relaunch: () => ipcRenderer.send(IPC.relaunch),
  getModelPath: () => ipcRenderer.invoke(IPC.modelPath),
  db,
  saveSnapshot: (pngDataUrl, suggestedName) =>
    ipcRenderer.invoke(IPC.saveSnapshot, pngDataUrl, suggestedName),
  printReportPdf: (suggestedName) => ipcRenderer.invoke(IPC.printReportPdf, suggestedName)
}

contextBridge.exposeInMainWorld('api', api)
