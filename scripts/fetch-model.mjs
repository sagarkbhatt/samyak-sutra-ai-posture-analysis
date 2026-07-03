/* Downloads the MediaPipe Pose Landmarker model and bundles it locally
   (offline requirement, §12). Run once: `npm run fetch:model`.
   Model: pose_landmarker_full (Apache-2.0). */
import { createWriteStream, existsSync, mkdirSync } from 'fs'
import { dirname, resolve } from 'path'
import { fileURLToPath } from 'url'
import { pipeline } from 'stream/promises'

const __dirname = dirname(fileURLToPath(import.meta.url))
// Served from the renderer's public dir so it loads over the same origin as the
// renderer in BOTH dev (http://localhost) and packaged (file://) builds — a
// file:// path can't be fetched from the dev http origin.
const OUT = resolve(__dirname, '../src/renderer/public/models/pose_landmarker_full.task')
const URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task'

if (existsSync(OUT)) {
  console.log('✓ Model already present:', OUT)
  process.exit(0)
}

mkdirSync(dirname(OUT), { recursive: true })
console.log('Downloading pose model…')
const res = await fetch(URL)
if (!res.ok || !res.body) {
  console.error(`✗ Download failed: HTTP ${res.status}. Bundle the .task file manually into resources/models/`)
  process.exit(1)
}
await pipeline(res.body, createWriteStream(OUT))
console.log('✓ Saved', OUT)
