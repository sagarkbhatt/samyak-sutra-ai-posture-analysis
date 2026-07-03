/* ============================================================
   MediaPipe Pose Landmarker wrapper (§8.5).

   Implements the frozen `PoseEngine` contract (src/shared/pipeline.ts):
     init(modelPath) → load the bundled model + WASM runtime
     estimate(frame, tsMs) → synchronous VIDEO-mode inference → PoseResult
     close() → release the landmarker

   ── WASM ASSET LOCATION (critical for integration) ─────────────────────────
   MediaPipe needs a "fileset" directory containing its WASM/glue files:
     vision_wasm_internal.{js,wasm}, vision_wasm_nosimd_internal.{js,wasm}, …
   These ship INSIDE the installed package at:
     node_modules/@mediapipe/tasks-vision/wasm/
   The app is OFFLINE-FIRST, so we do NOT use a CDN. We resolve the wasm dir at
   build time from the package's own module URL via `import.meta.url`:

     new URL('../../../node_modules/@mediapipe/tasks-vision/wasm', import.meta.url)

   In the electron-vite renderer build, `import.meta.url` resolves against the
   emitted bundle, and Vite rewrites the `new URL(..., import.meta.url)` asset
   reference so the `wasm/` directory is copied next to the bundle. If the
   integrator prefers explicit control, call `init(modelPath, wasmBasePath)`
   with an absolute/served path to a directory holding those wasm files (e.g.
   copied into the app's resources). The default keeps everything bundled and
   fully offline.
   ============================================================ */
import type { PoseEngine } from '../../shared/pipeline'
import type { Landmark2D, PoseResult, WorldLandmark } from '../../shared/types'
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import type { Landmark, NormalizedLandmark } from '@mediapipe/tasks-vision'

/**
 * Default location of the bundled MediaPipe WASM fileset. The fileset is copied
 * into the renderer's public dir (scripts/copy-wasm.mjs) so it ships beside
 * index.html and loads offline in both dev and packaged builds — resolved
 * relative to the document base URL, never from node_modules or a CDN (§12).
 */
function defaultWasmBasePath(): string {
  const base =
    typeof document !== 'undefined' && document.baseURI ? document.baseURI : import.meta.url
  return new URL('wasm', base).href
}

const EMPTY_RESULT = (timestampMs: number): PoseResult => ({
  world: [],
  screen: [],
  timestampMs,
  present: false
})

function toWorld(l: Landmark): WorldLandmark {
  return { x: l.x, y: l.y, z: l.z, visibility: l.visibility ?? 0 }
}

function toScreen(l: NormalizedLandmark): Landmark2D {
  return { x: l.x, y: l.y, z: l.z, visibility: l.visibility ?? 0 }
}

/**
 * Create the pose engine. Optionally pass an explicit `wasmBasePath` to
 * override where the MediaPipe WASM fileset is loaded from (see file header).
 */
export function createPoseEngine(wasmBasePath?: string): PoseEngine {
  let landmarker: PoseLandmarker | null = null

  return {
    async init(modelPath: string): Promise<void> {
      const basePath = wasmBasePath ?? defaultWasmBasePath()
      const fileset = await FilesetResolver.forVisionTasks(basePath)
      landmarker = await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: modelPath },
        runningMode: 'VIDEO',
        numPoses: 1,
        outputSegmentationMasks: false
      })
    },

    estimate(frame, timestampMs): PoseResult {
      if (landmarker == null) return EMPTY_RESULT(timestampMs)

      const result = landmarker.detectForVideo(frame, timestampMs)
      const world = result.worldLandmarks?.[0]
      const screen = result.landmarks?.[0]
      if (world == null || screen == null || world.length === 0) {
        return EMPTY_RESULT(timestampMs)
      }

      return {
        world: world.map(toWorld),
        screen: screen.map(toScreen),
        timestampMs,
        present: true
      }
    },

    close(): void {
      landmarker?.close()
      landmarker = null
    }
  }
}
