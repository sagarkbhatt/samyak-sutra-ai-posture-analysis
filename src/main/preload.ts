/* Preload — FOUNDATION STUB (owned by Agent 1).
   Exposes a typed `window.api`. Agent 1 wires these to real IPC handlers. */
import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type RendererApi } from '../shared/types'

const api: RendererApi = {
  listSources: () => ipcRenderer.invoke(IPC.listSources),
  getPermissionStatus: () => ipcRenderer.invoke(IPC.permissionStatus),
  openPrivacySettings: () => ipcRenderer.invoke(IPC.openPrivacySettings),
  relaunch: () => ipcRenderer.send(IPC.relaunch),
  getModelPath: () => ipcRenderer.invoke(IPC.modelPath)
}

contextBridge.exposeInMainWorld('api', api)
