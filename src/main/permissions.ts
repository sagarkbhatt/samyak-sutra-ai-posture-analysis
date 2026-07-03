/* macOS Screen Recording permission (owned by Agent 1).
   The renderer never touches Electron APIs directly — it asks main for the
   current permission status, and (if not granted) opens the System Settings
   pane so the doctor can grant it. macOS requires a relaunch after granting
   Screen Recording, so we expose a relaunch helper too (§12, §13). */
import { app, shell, systemPreferences } from 'electron'
import type { PermissionStatus } from '../shared/types'

/**
 * Current Screen Recording permission for this app.
 *
 * On macOS `getMediaAccessStatus('screen')` returns one of
 * 'granted' | 'denied' | 'restricted' | 'not-determined', which maps 1:1 onto
 * our shared `PermissionStatus`. On any non-mac platform (dev on another OS)
 * screen capture is not gated, so we report 'granted'. Anything unexpected
 * collapses to 'unknown' so the UI can show a neutral fallback.
 */
export function getScreenPermissionStatus(): PermissionStatus {
  if (process.platform !== 'darwin') return 'granted'

  try {
    const status = systemPreferences.getMediaAccessStatus('screen')
    switch (status) {
      case 'granted':
      case 'denied':
      case 'restricted':
      case 'not-determined':
        return status
      default:
        return 'unknown'
    }
  } catch {
    return 'unknown'
  }
}

/**
 * Deep-link into System Settings → Privacy & Security → Screen Recording so the
 * doctor can toggle permission for this app. There is no programmatic prompt
 * for Screen Recording on macOS; opening the pane is the sanctioned path (§12).
 */
export async function openPrivacySettings(): Promise<void> {
  if (process.platform !== 'darwin') return
  await shell.openExternal(
    'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
  )
}

/**
 * Relaunch the app. macOS only starts honouring a freshly granted Screen
 * Recording permission after the process restarts, so the UI calls this once
 * the doctor confirms they've enabled it in System Settings (§12).
 */
export function relaunchApp(): void {
  app.relaunch()
  app.exit(0)
}
