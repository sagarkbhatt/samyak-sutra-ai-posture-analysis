/* Source enumeration for screen capture (owned by Agent 1).
   PRIVACY: main NEVER touches pixels — it only lists the windows/screens the
   doctor can pick. The renderer performs the actual capture from its own
   `getUserMedia({ chromeMediaSource: 'desktop', ... })` using the id we return
   here (§12 no-recording rule, §13 capture pipeline). */
import { desktopCapturer } from 'electron'
import type { CaptureSource } from '../shared/types'

/** Thumbnail size for the picker — small; this is a chooser, not a preview. */
const THUMBNAIL_SIZE = { width: 320, height: 200 }

/**
 * List the available capture sources (open windows + whole screens) mapped to
 * the shared `CaptureSource` shape the renderer consumes.
 *
 * - `id`                is the opaque handle the renderer passes to
 *                       `chromeMediaSourceId` when it opens the stream.
 * - `thumbnailDataUrl`  is a PNG data URL for the picker tile.
 * - `appIcon`           is the owning app's icon as a data URL, or null when
 *                       Electron doesn't supply one (screens, some windows).
 *
 * A source can vanish between enumeration and use (window closed/minimised).
 * That's handled gracefully here: any source whose thumbnail can't be read is
 * skipped rather than throwing, and the whole call resolves to `[]` on failure
 * so the renderer can show its "no sources / re-scan" prompt (§8.2).
 */
export async function listSources(): Promise<CaptureSource[]> {
  let sources: Electron.DesktopCapturerSource[]
  try {
    sources = await desktopCapturer.getSources({
      types: ['window', 'screen'],
      thumbnailSize: THUMBNAIL_SIZE,
      fetchWindowIcons: true
    })
  } catch {
    // desktopCapturer itself failed (e.g. permission not yet granted). The
    // renderer distinguishes "no permission" via the permission IPC, so here we
    // simply report an empty list rather than crashing the handler.
    return []
  }

  const mapped: CaptureSource[] = []
  for (const source of sources) {
    try {
      // A source captured in the list may already be gone; reading its
      // thumbnail/name is where that surfaces. Guard per-source so one dead
      // window doesn't drop the rest of the list.
      const thumbnailDataUrl = source.thumbnail?.isEmpty()
        ? ''
        : source.thumbnail.toDataURL()

      const appIcon =
        source.appIcon && !source.appIcon.isEmpty()
          ? source.appIcon.toDataURL()
          : null

      mapped.push({
        id: source.id,
        name: source.name || 'Untitled',
        thumbnailDataUrl,
        appIcon
      })
    } catch {
      // Source disappeared mid-map — skip it and keep going.
      continue
    }
  }

  return mapped
}
