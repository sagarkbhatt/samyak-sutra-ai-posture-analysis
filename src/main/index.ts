/* Electron main entry (owned by Agent 1).
   Boots a single window that hosts the React renderer, wires the capture /
   permission / model IPC surface, and enforces a single instance. Main stays
   pixel-free: it lists sources, reports Screen Recording permission, and serves
   the local model path — the renderer performs capture + inference (§12, §13). */
import { app, BrowserWindow, nativeImage } from 'electron'
import { join } from 'path'
import { closeDatabase, initDatabase } from './db'
import { registerIpcHandlers } from './ipc'

// Main + preload are built as CommonJS (Electron-safe), so `__dirname` is a
// native global — no import.meta / fileURLToPath needed.

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 640,
    show: false,
    backgroundColor: '#F9FAFB',
    title: 'Samyak Sutra — AI Posture Analysis',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: join(__dirname, '../preload/preload.js'),
      sandbox: false,
      contextIsolation: true
    }
  })

  // Show only once the renderer has painted, so we never flash an empty frame
  // over the #F9FAFB background.
  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
    // In dev, open DevTools so engine/capture errors are visible in the console.
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/** Set the Dock icon in dev (packaged builds take it from the .icns bundle). */
function setDockIcon(): void {
  if (process.platform !== 'darwin' || app.isPackaged || !app.dock) return
  // build/logo.png ships as the source art; resolve it relative to project root
  // in dev. Missing/invalid icon is non-fatal — skip silently.
  const icon = nativeImage.createFromPath(join(process.cwd(), 'build/logo.png'))
  if (!icon.isEmpty()) app.dock.setIcon(icon)
}

// ---- Single-instance lock ----------------------------------------------------
// A second launch must not open a competing window (and fight over the capture
// source); focus the existing one instead.
const gotSingleInstanceLock = app.requestSingleInstanceLock()

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    setDockIcon()
    registerIpcHandlers()
    // Persistence (WS4): open + migrate the SQLite store under userData and
    // register the db:* IPC handlers before the renderer can call them.
    initDatabase()
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// Close the SQLite store on the way out (clean close checkpoints the WAL).
app.on('will-quit', () => {
  closeDatabase()
})
