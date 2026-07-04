/* ============================================================
   SQLite persistence (WS4).
     schema.ts — DDL + PRAGMA user_version migrations
     repo.ts   — typed better-sqlite3 repository (DbApi semantics,
                 electron-free so vitest can hit it directly)
     ipc.ts    — one ipcMain.handle per IPC.db* channel
   DB file lives under app.getPath('userData'). Raw frames are NEVER
   written — structured measurements only (+ explicit snapshot exports,
   which are handled by the export IPC, not the DB).
   The exported names below are FROZEN (called from src/main/index.ts).
   ============================================================ */
export { initDatabase, closeDatabase } from './ipc'
