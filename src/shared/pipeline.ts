/* ============================================================
   The measurement pipeline contract — the integration seam.
   Agents 2 (pose/math), 3 (view), 5 (overlay/loop) and 6 (session)
   all implement/consume these signatures. Foundation-owned; frozen.

   Data flow per frame (§7, §8.5–8.7):
     getFrame() -> PoseEngine.estimate() -> PoseResult
       -> buildBodyFrame() -> planeDecomp()/angles()/reps()  (Agent 2)
       -> estimateView()/gate()                              (Agent 3)
       -> FrameAnalysis  -> OverlayCanvas + sessionStore      (Agents 5, 6)
   ============================================================ */
import type {
  BodyFrame,
  MovementDef,
  PlaneComponents,
  PoseResult,
  Reliability,
  ReliabilityGate,
  RomState,
  Side,
  Thresholds,
  ViewEstimate
} from './types'

/** Agent 2: pose estimation wrapper. */
export interface PoseEngine {
  /** Load the bundled MediaPipe model. Resolve when ready to estimate. */
  init(modelPath: string): Promise<void>
  /** Run pose on one already-cropped frame. Cheap to call in a rAF loop. */
  estimate(frame: ImageBitmap | HTMLVideoElement | HTMLCanvasElement, timestampMs: number): PoseResult
  close(): void
}

/** Agent 2: build the patient-local coordinate frame for a pose. */
export type BuildBodyFrame = (pose: PoseResult) => BodyFrame | null

/** Agent 2: decompose the active joint's motion into anatomical planes. */
export type DecomposeMovement = (
  pose: PoseResult,
  frame: BodyFrame,
  movement: MovementDef,
  side: Side | 'center'
) => PlaneComponents | null

/** Agent 3: estimate the patient facing/view from a pose. */
export type EstimateView = (pose: PoseResult, thresholds: Thresholds) => ViewEstimate

/** Agent 3: gate a measurement's reliability against the required view. */
export type GateReliability = (
  movement: MovementDef,
  view: ViewEstimate,
  baseReliability: Reliability,
  thresholds: Thresholds
) => ReliabilityGate

/**
 * The per-frame result the overlay renders and the session logs.
 * Assembled by the capture loop (Agent 5) from Agent 2 + 3 outputs.
 */
export interface FrameAnalysis {
  pose: PoseResult
  bodyFrame: BodyFrame | null
  /** Primary angle for the active movement, in its measured plane (deg). */
  activeAngleDeg: number | null
  planes: PlaneComponents | null
  view: ViewEstimate
  gate: ReliabilityGate
  rom: RomState
}
