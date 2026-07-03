/* Copies the MediaPipe tasks-vision WASM fileset into the renderer's public
   dir so it ships with the app and loads offline (§12) — no CDN, no reliance
   on node_modules existing in a packaged build. Run via `npm run copy:wasm`
   (also runs automatically before build). */
import { cpSync, existsSync, mkdirSync } from 'fs'
import { dirname, resolve } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SRC = resolve(__dirname, '../node_modules/@mediapipe/tasks-vision/wasm')
const DEST = resolve(__dirname, '../src/renderer/public/wasm')

if (!existsSync(SRC)) {
  console.error('✗ MediaPipe wasm not found at', SRC, '— run npm install first.')
  process.exit(1)
}
mkdirSync(DEST, { recursive: true })
cpSync(SRC, DEST, { recursive: true })
console.log('✓ Copied MediaPipe wasm →', DEST)
