/* ============================================================
   Explicit user exports (WS4) — snapshot PNG + report PDF.

   Privacy (§12): these two handlers are the ONLY pixel path out of
   the app, and both are EXPLICIT doctor-initiated actions behind a
   native save dialog — nothing is written without the doctor choosing
   a destination. Main stays pixel-free otherwise: the snapshot bytes
   arrive already rendered by the renderer, pass straight to disk, and
   are never retained, logged, or stored in the database (the DB keeps
   only the resulting file *path* on the observation, if the renderer
   chooses to record it).
   ============================================================ */
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { writeFile } from 'fs/promises'
import { basename, join } from 'path'
import { IPC } from '../shared/types'

/** Default export directory: Downloads keeps exports easy to find/purge. */
function defaultExportPath(suggestedName: string, extension: string): string {
  // basename() guards against a path-traversal-y suggested name from the
  // renderer; the doctor still confirms/edits the final path in the dialog.
  const name = basename(suggestedName)
  const withExt = name.toLowerCase().endsWith(`.${extension}`) ? name : `${name}.${extension}`
  return join(app.getPath('downloads'), withExt)
}

/** Save-dialog wrapper: returns the chosen path, or null when cancelled. */
async function askSavePath(
  win: BrowserWindow | null,
  title: string,
  defaultPath: string,
  filterName: string,
  extension: string
): Promise<string | null> {
  const options: Electron.SaveDialogOptions = {
    title,
    defaultPath,
    filters: [{ name: filterName, extensions: [extension] }]
  }
  // Attach to the calling window when it still exists (sheet on macOS).
  const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
  return result.canceled || !result.filePath ? null : result.filePath
}

/**
 * Register the export IPC handlers. Call once, after app.whenReady()
 * (invoked from registerIpcHandlers in ipc.ts).
 *
 *   saveSnapshot(pngDataUrl, suggestedName)  → Promise<string | null>
 *   printReportPdf(suggestedName)            → Promise<string | null>
 *
 * Both resolve to the written absolute path, or null when the doctor
 * cancels the dialog.
 */
export function registerExportHandlers(): void {
  ipcMain.handle(
    IPC.saveSnapshot,
    async (event, pngDataUrl: string, suggestedName: string): Promise<string | null> => {
      // Strict PNG data-URL check: this channel must not become a generic
      // "write arbitrary bytes" primitive for the renderer.
      const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(pngDataUrl)
      if (!match) throw new Error('[export] saveSnapshot expects a base64 PNG data URL')

      const win = BrowserWindow.fromWebContents(event.sender)
      const filePath = await askSavePath(
        win,
        'Save annotated snapshot',
        defaultExportPath(suggestedName, 'png'),
        'PNG image',
        'png'
      )
      if (!filePath) return null

      await writeFile(filePath, Buffer.from(match[1], 'base64'))
      return filePath
    }
  )

  ipcMain.handle(
    IPC.printReportPdf,
    async (event, suggestedName: string): Promise<string | null> => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (!win) return null

      // Ask for the destination BEFORE rendering: a cancelled dialog then
      // costs nothing and no PDF bytes ever exist.
      const filePath = await askSavePath(
        win,
        'Save report as PDF',
        defaultExportPath(suggestedName, 'pdf'),
        'PDF document',
        'pdf'
      )
      if (!filePath) return null

      // printBackground keeps the report's charts/reliability chips legible —
      // the report styling relies on background fills.
      const pdf = await win.webContents.printToPDF({ printBackground: true })
      await writeFile(filePath, pdf)
      return filePath
    }
  )
}
