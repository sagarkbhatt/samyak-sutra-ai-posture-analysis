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
  CalibrationState,
  Landmark2D,
  MovementDef,
  OneEuroParams,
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

/* ============================================================
   V2 CONTRACTS — accuracy pipeline (WS1), calibration application
   (WS2), measure registry + derived skeleton (WS3). Frozen Phase 0.
   ============================================================ */

/* ---- WS1: accuracy layer between poseEngine.estimate() and consumers ---- */

/** Stateful landmark stream filter (One-Euro on world+screen streams). */
export interface LandmarkFilter {
  /** Filter one pose in place-order; returns a NEW PoseResult. */
  apply(pose: PoseResult): PoseResult
  reset(): void
  setParams(params: OneEuroParams): void
}

/** Per-frame quality verdict feeding aggregation weights (WS1 steps 3–5). */
export interface FrameQuality {
  /** Mean visibility of the landmarks involved in the active measurement. */
  visibility: number
  /** False when limb lengths deviate from the running median (depth-untrust). */
  segmentSanityOk: boolean
  /** Active joint angular velocity (deg/s); NaN until 2 samples exist. */
  angularVelocityDegS: number
  /** True when the joint has genuinely paused (end-range hold). */
  paused: boolean
  /** 0..1 aggregation weight; 0 = frame rejected outright. */
  weight: number
}

/** Stateful per-movement quality assessor (owns the running medians). */
export interface QualityAssessor {
  assess(pose: PoseResult, angleDeg: number | null, timestampMs: number): FrameQuality
  reset(): void
}

/* ---- WS1: hold-to-measure aggregator (explicit capture) ---- */

export type CapturePhase = 'idle' | 'countdown' | 'sampling' | 'done' | 'failed'

export interface CaptureProgress {
  phase: CapturePhase
  /** ms remaining in the current phase (countdown or sampling window). */
  remainingMs: number
  samplesCollected: number
  samplesTarget: number
}

/** Aggregated result of one hold-to-measure capture. */
export interface CaptureOutcome {
  /** Weighted median angle over accepted samples (deg). */
  valueDeg: number
  sampleCount: number
  stdDevDeg: number
  /** 0..1 — combines sample count, spread and mean weight. */
  confidence: number
  startedAt: number
  endedAt: number
}

export interface MeasurementAggregator {
  /** Arm the capture: countdown, then collect the sampling window. */
  begin(nowMs: number): void
  cancel(): void
  /** Feed one frame; drives the phase machine. Call every processed frame. */
  push(angleDeg: number | null, quality: FrameQuality, timestampMs: number): CaptureProgress
  readonly progress: CaptureProgress
  /** Non-null once phase === 'done'. */
  readonly outcome: CaptureOutcome | null
}

/* ---- WS2: calibration application ---- */

/**
 * Applies CalibrationState to a raw angle: neutral-zero offset for the
 * movement + (optionally) camera-geometry correction. Pure.
 */
export type ApplyCalibration = (
  rawAngleDeg: number,
  movement: MovementDef,
  calibration: CalibrationState | null
) => number

/* ---- WS3: measure registry (movements beyond vertex+rays) ---- */

/** A named measurement fn for MovementDef.measure. Pure per frame. */
export type MeasureFn = (
  pose: PoseResult,
  bodyFrame: BodyFrame | null,
  side: Side | 'center'
) => number | null

/** Multi-metric static posture scan: metric key → degrees. */
export type ScanFn = (
  pose: PoseResult,
  bodyFrame: BodyFrame | null
) => Record<string, number> | null

/* ---- WS3/WS5: derived skeleton (Part E-overlay — neck/spine/pelvis) ---- */

/** Screen-space derived points; null when source landmarks aren't visible. */
export interface DerivedSkeleton {
  earMid: Landmark2D | null
  shoulderMid: Landmark2D | null
  /** C7 / cervicothoracic proxy (neck base). */
  neckBase: Landmark2D | null
  midTrunk: Landmark2D | null
  hipMid: Landmark2D | null
  /** Segments to draw, as pairs of the above keys. */
  segments: [keyof Omit<DerivedSkeleton, 'segments'>, keyof Omit<DerivedSkeleton, 'segments'>][]
}

export type DeriveSkeleton = (pose: PoseResult, minVisibility: number) => DerivedSkeleton

/**
 * The per-frame result the overlay renders and the session logs.
 * Assembled by the capture loop (Agent 5) from Agent 2 + 3 outputs.
 * V2 fields are optional/nullable — assembled when the V2 loop runs.
 */
export interface FrameAnalysis {
  pose: PoseResult
  bodyFrame: BodyFrame | null
  /** Primary angle for the active movement, in its measured plane (deg).
   *  V2: filtered + calibration-applied when those subsystems are active. */
  activeAngleDeg: number | null
  planes: PlaneComponents | null
  view: ViewEstimate
  gate: ReliabilityGate
  rom: RomState
  /* ---- V2 additive ---- */
  /** Per-frame quality (WS1); null before the assessor has data. */
  quality?: FrameQuality | null
  /** Live hold-to-measure state (WS1); null when no capture is armed. */
  capture?: CaptureProgress | null
  /** Derived neck/spine/pelvis points for the overlay (WS3). */
  derived?: DerivedSkeleton | null
  /** Compensation metrics evaluated this frame (rule id → deg). */
  compensation?: Record<string, number> | null
  /** Multi-metric values when the active movement is a posture scan. */
  scanMetrics?: Record<string, number> | null
}
