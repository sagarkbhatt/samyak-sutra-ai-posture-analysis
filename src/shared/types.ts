/* ============================================================
   Samyak Sutra — AI Posture Analysis
   SHARED CONTRACTS — the single source of truth crossing every
   module boundary. Agents code against these types and MUST NOT
   change them without coordination (they are the integration seam).
   ============================================================ */

/* ---------- Pose / landmarks ---------- */

/** MediaPipe landmark indices (33-point BlazePose topology). */
export enum PoseLandmark {
  NOSE = 0,
  LEFT_EYE_INNER = 1,
  LEFT_EYE = 2,
  LEFT_EYE_OUTER = 3,
  RIGHT_EYE_INNER = 4,
  RIGHT_EYE = 5,
  RIGHT_EYE_OUTER = 6,
  LEFT_EAR = 7,
  RIGHT_EAR = 8,
  MOUTH_LEFT = 9,
  MOUTH_RIGHT = 10,
  LEFT_SHOULDER = 11,
  RIGHT_SHOULDER = 12,
  LEFT_ELBOW = 13,
  RIGHT_ELBOW = 14,
  LEFT_WRIST = 15,
  RIGHT_WRIST = 16,
  LEFT_PINKY = 17,
  RIGHT_PINKY = 18,
  LEFT_INDEX = 19,
  RIGHT_INDEX = 20,
  LEFT_THUMB = 21,
  RIGHT_THUMB = 22,
  LEFT_HIP = 23,
  RIGHT_HIP = 24,
  LEFT_KNEE = 25,
  RIGHT_KNEE = 26,
  LEFT_ANKLE = 27,
  RIGHT_ANKLE = 28,
  LEFT_HEEL = 29,
  RIGHT_HEEL = 30,
  LEFT_FOOT_INDEX = 31,
  RIGHT_FOOT_INDEX = 32
}

/** Normalised 2D pixel landmark (x,y in [0,1] of the cropped frame). */
export interface Landmark2D {
  x: number
  y: number
  z: number
  visibility: number
}

/** Metric 3D world landmark (metres, origin ~mid-hip), used for angle math. */
export interface WorldLandmark {
  x: number
  y: number
  z: number
  visibility: number
}

/** One pose estimation for a single frame. Arrays are length 33 or empty. */
export interface PoseResult {
  world: WorldLandmark[]
  screen: Landmark2D[]
  /** Wall-clock ms when the frame was captured. */
  timestampMs: number
  /** True when a pose was detected this frame. */
  present: boolean
}

/* ---------- Geometry / anatomy ---------- */

export type Vec3 = readonly [number, number, number]

/** Patient-local coordinate frame built per frame (unit vectors, world space). */
export interface BodyFrame {
  /** mid-hip → mid-shoulder */
  up: Vec3
  /** right-hip → left-hip (mediolateral) */
  mediolateral: Vec3
  /** up × mediolateral (anterior-posterior) */
  ap: Vec3
  /** world-space origin (mid-hip). */
  origin: Vec3
}

export type AnatomicalPlane = 'sagittal' | 'frontal' | 'transverse'

/** A joint angle decomposed into the three anatomical planes (degrees). */
export interface PlaneComponents {
  sagittal: number
  frontal: number
  transverse: number
}

/* ---------- View detection & reliability ---------- */

export type ViewKind = 'front' | 'side' | 'angled'
export type Reliability = 'high' | 'medium' | 'low'

export interface ViewEstimate {
  view: ViewKind
  /** Estimated facing angle in degrees (0 = front-on, 90 = full side). */
  facingDeg: number
  /** 0..1 confidence in the view estimate. */
  confidence: number
}

/** Result of gating a measurement against the required view. */
export interface ReliabilityGate {
  /** False → grey out the reading in the UI. */
  usable: boolean
  reliability: Reliability
  /** Doctor-facing nudge, e.g. "Ask patient to turn side-on." */
  nudge?: string
}

/* ---------- Movement configuration (D2) ---------- */

export type Region = 'neck' | 'shoulder' | 'elbow' | 'trunk' | 'hip' | 'knee' | 'ankle' | 'posture'
export type Side = 'left' | 'right' | 'bilateral'

/** A tracked joint expressed as the landmark triple whose angle is measured. */
export interface JointSpec {
  /** Landmark forming the angle vertex. */
  vertex: PoseLandmark
  /** Two rays from the vertex. */
  a: PoseLandmark
  b: PoseLandmark
}

/** One selectable movement (from D2; §8.4, §9.2). */
export interface MovementDef {
  id: string
  region: Region
  label: string
  plane: AnatomicalPlane
  requiredView: ViewKind
  /** Sides the doctor may choose; [] for centre-line movements (e.g. trunk). */
  sides: Side[]
  /** Scripted positioning instruction to relay (§9.3). */
  instruction: string
  /** [min, max] normal/target ROM in degrees (D3). */
  targetRom: [number, number]
  /** Baseline reliability for this movement in its required view. */
  reliability: Reliability
  /** Whether this is a static posture reading vs a dynamic ROM movement. */
  kind: 'rom' | 'posture'
  /**
   * Joint spec keyed by side ('center' for non-lateral movements). The engine
   * measures the angle at `vertex` between rays to `a` and `b`.
   */
  joints: Partial<Record<Side | 'center', JointSpec>>
}

/* ---------- Thresholds configuration (D3) ---------- */

export interface Thresholds {
  /** Craniovertebral angle below this = forward head posture (§8.7). */
  cvaForwardHeadDeg: number
  /** Shoulder height asymmetry (deg from horizontal) flagged above this. */
  shoulderLevelDeg: number
  /** Lateral neck tilt (deg from vertical) flagged above this. */
  lateralNeckTiltDeg: number
  /** Pelvic tilt (deg) flagged above this — low confidence label. */
  pelvicTiltDeg: number
  /** Min landmark visibility to trust a measurement. */
  minVisibility: number
  /** Facing-angle band (deg) that still counts as "front"/"side". */
  viewToleranceDeg: number
}

/* ---------- Measurement runtime ---------- */

/** Live ROM tracker state for the active movement. */
export interface RomState {
  currentDeg: number
  minDeg: number
  maxDeg: number
  excursionDeg: number
  reps: number
}

/* ---------- Session & summary (§11) ---------- */

export type SessionStatus = 'idle' | 'running' | 'paused' | 'ended'

/** One logged observation — mirrors the §11.2 Zoho-ready JSON exactly. */
export interface Observation {
  region: Region
  side: Side | null
  movement: string
  plane: AnatomicalPlane
  view_used: ViewKind
  reps: number
  rom_min: number
  rom_max: number
  excursion: number
  target_rom: [number, number]
  reliability: Reliability
  quality_flags: string[]
  /** Static posture value (e.g. CVA degrees) when kind === 'posture'. */
  posture_value?: number
}

export interface SessionState {
  status: SessionStatus
  startedAt: number | null
  durationMin: number
  observations: Observation[]
  notes: string
  patientRef: string
}

/** The exported document (§11.2). */
export interface SummaryDoc {
  session_date: string
  patient_ref: string
  duration_min: number
  observations: Observation[]
  doctor_notes: string
}

/* ---------- Capture / IPC ---------- */

export interface CaptureSource {
  id: string
  name: string
  thumbnailDataUrl: string
  appIcon: string | null
}

export type PermissionStatus = 'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown'

/** Pixel rectangle (in captured-frame coords) for the patient tile crop. */
export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

/** Typed IPC channel names shared by main <-> renderer. */
export const IPC = {
  listSources: 'capture:list-sources',
  permissionStatus: 'capture:permission-status',
  openPrivacySettings: 'capture:open-privacy-settings',
  relaunch: 'app:relaunch',
  modelPath: 'app:model-path'
} as const

/** Shape of `window.api` exposed by preload. */
export interface RendererApi {
  listSources(): Promise<CaptureSource[]>
  getPermissionStatus(): Promise<PermissionStatus>
  openPrivacySettings(): Promise<void>
  relaunch(): void
  /** Absolute file path (or file:// URL) to the bundled pose model. */
  getModelPath(): Promise<string>
}

declare global {
  interface Window {
    api: RendererApi
  }
}
