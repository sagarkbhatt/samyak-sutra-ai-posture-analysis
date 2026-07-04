/* IPC surface (owned by Agent 1).
   Registers exactly one handler per channel in the shared `IPC` map and keeps
   their return types in lockstep with `RendererApi`. Nothing here touches
   captured pixels — main lists sources, reports permission, and serves the
   local model path; the renderer does capture + inference (§12, §13). */
import { app, ipcMain } from 'electron'
import { join, resolve } from 'path'
import { pathToFileURL } from 'url'
import { IPC } from '../shared/types'
import type { CaptureSource, PermissionStatus } from '../shared/types'
import { listSources } from './capture'
import { registerExportHandlers } from './exports'
import { getScreenPermissionStatus, openPrivacySettings, relaunchApp } from './permissions'

/** Path to the bundled MediaPipe pose model, relative to the resources root. */
const MODEL_RELATIVE = 'models/pose_landmarker_full.task'

/**
 * Absolute location of the bundled pose model, returned as a `file://` URL
 * string so the renderer can `fetch()` it (MediaPipe reads the .task as bytes).
 *
 * - dev  → lives under `<project>/resources/models/...` (see electron.vite /
 *          electron-builder `extraResources`).
 * - prod → copied to `process.resourcesPath/models/...` by electron-builder.
 */
function getModelPath(): string {
  const absolute = app.isPackaged
    ? join(process.resourcesPath, MODEL_RELATIVE)
    : resolve('resources', MODEL_RELATIVE)
  return pathToFileURL(absolute).toString()
}

/**
 * Register every IPC handler. Call once, after `app.whenReady()`.
 * Each registration mirrors a method on `RendererApi`:
 *   listSources          → Promise<CaptureSource[]>
 *   getPermissionStatus  → Promise<PermissionStatus>
 *   openPrivacySettings  → Promise<void>
 *   relaunch             → void (fire-and-forget `.send`)
 *   getModelPath         → Promise<string>  (file:// URL)
 *   saveSnapshot         → Promise<string | null>  (exports.ts, WS4)
 *   printReportPdf       → Promise<string | null>  (exports.ts, WS4)
 * (The db:* channels are registered separately by initDatabase in db/.)
 */
export function registerIpcHandlers(): void {
  ipcMain.handle(IPC.listSources, async (): Promise<CaptureSource[]> => listSources())

  ipcMain.handle(
    IPC.permissionStatus,
    async (): Promise<PermissionStatus> => getScreenPermissionStatus()
  )

  ipcMain.handle(IPC.openPrivacySettings, async (): Promise<void> => {
    await openPrivacySettings()
  })

  ipcMain.handle(IPC.modelPath, async (): Promise<string> => getModelPath())

  // Relaunch is a one-way signal (preload uses `ipcRenderer.send`); the process
  // exits inside the helper, so there is nothing to return.
  ipcMain.on(IPC.relaunch, () => {
    relaunchApp()
  })

  // Explicit doctor-initiated exports (snapshot PNG / report PDF) — the only
  // pixel path out of the app (§12); implemented in exports.ts.
  registerExportHandlers()
}
