/* ============================================================
   Cross-component contracts for the renderer.
   Agents 4 (ui), 5 (overlay) and 6 (session) build against these
   so final composition is a wire-up, not a rewrite. Foundation-owned.
   ============================================================ */
import type { CropRect, MovementDef, Observation, SessionState, Side } from './types'
import type { FrameAnalysis } from './pipeline'

/** The doctor's current selection driving measurement (Agent 4 -> loop). */
export interface ActiveSelection {
  movement: MovementDef
  side: Side | 'center'
}

/* ---- Agent 5: overlay/index.ts public API ---- */

export interface OverlayCanvasProps {
  /** The cropped patient <video> element being analysed. */
  video: HTMLVideoElement | null
  crop: CropRect | null
  analysis: FrameAnalysis | null
  selection: ActiveSelection | null
}

export interface LiveReadoutsProps {
  analysis: FrameAnalysis | null
  selection: ActiveSelection | null
  sessionTimerSec: number
}

/** Options for the capture->engine->analysis loop the renderer runs. */
export interface CaptureLoopOptions {
  video: HTMLVideoElement
  crop: CropRect | null
  selection: ActiveSelection | null
  modelPath: string
  /** Called with each analysed frame (~≥15fps). */
  onFrame: (a: FrameAnalysis) => void
  /** Effective processed FPS, emitted ~1/sec. */
  onFps?: (fps: number) => void
}

export interface CaptureLoopHandle {
  stop(): void
  /** Reset ROM min/max/reps when a new movement/session starts. */
  resetRom(): void
}

/* ---- Agent 6: session/index.ts public API ---- */

export interface SummaryScreenProps {
  session: SessionState
  onEditObservation: (index: number, patch: Partial<Observation>) => void
  onEditNotes: (notes: string) => void
  onEditPatientRef: (ref: string) => void
  onClose: () => void
}

/** Session store hook surface (Agent 6). */
export interface SessionApi {
  state: SessionState
  start(): void
  end(): void
  pause(): void
  resume(): void
  /** Log/replace the observation for a completed movement. */
  logObservation(obs: Observation): void
  editObservation(index: number, patch: Partial<Observation>): void
  setNotes(notes: string): void
  setPatientRef(ref: string): void
  reset(): void
}
