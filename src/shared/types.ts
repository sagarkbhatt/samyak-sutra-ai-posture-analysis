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
/** 'coarse' (V2) = directionally useful but not goniometric — depth-limited. */
export type Reliability = 'high' | 'medium' | 'low' | 'coarse'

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
  /**
   * 'rom' = dynamic ROM · 'posture' = static reading · 'functional' (V2) =
   * whole-body functional test (squat, sit-to-stand, balance…).
   */
  kind: 'rom' | 'posture' | 'functional'
  /**
   * Joint spec keyed by side ('center' for non-lateral movements). The engine
   * measures the angle at `vertex` between rays to `a` and `b`.
   */
  joints: Partial<Record<Side | 'center', JointSpec>>
  /* ---- V2 additive (all optional so V1 config stays valid) ---- */
  /**
   * Named measurement strategy registered in `engine/pose/measures.ts`.
   * When absent the default joint-triple `primaryAngle` is used. Movements
   * that cannot be expressed as vertex+two-rays (CVA-style projections,
   * posture scans, functional tests) name their measure fn here.
   */
  measure?: string
  /** Additional views that still yield a usable (possibly downgraded) reading. */
  altViews?: ViewKind[]
  /** Compensation rule ids (compensations.json) checked while measuring. */
  compensations?: string[]
  /** Static posture scans: metric keys this scan reports (multi-metric). */
  metrics?: string[]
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
  /* ---- V2 additive (optional → V1 exports stay valid; snake_case = Zoho) ---- */
  /** Wall-clock ms when the observation was captured (hold-to-measure end). */
  captured_at?: number
  /** % of the age/sex-adjusted normative ROM achieved (analytics). */
  normative_pct?: number | null
  /** Degrees short of the normative max (analytics). */
  normative_deficit?: number | null
  /** Bilateral asymmetry vs the paired side, % (analytics; null if unpaired). */
  asymmetry_pct?: number | null
  /** Compensation rule ids that fired during the capture. */
  compensation_flags?: string[]
  /** Movement quality 0..1 — smoothness (inverse normalised jerk). */
  smoothness?: number | null
  /** Movement quality 0..1 — rep-to-rep consistency. */
  consistency?: number | null
  /** Aggregate capture confidence 0..1 (hold-to-measure aggregator). */
  confidence?: number | null
  /** Frames aggregated into this observation (hold-to-measure). */
  sample_count?: number
  /** Whether a neutral-zero calibration was applied. */
  calibrated?: boolean
  /** Per-observation clinician note. */
  note?: string
  /** Absolute path of a user-exported annotated snapshot, if any. */
  snapshot_path?: string | null
  /** Protocol this observation was captured under, if any. */
  protocol_id?: string | null
  /** Static posture scans: named metric values (deg) for multi-metric scans. */
  metric_values?: Record<string, number>
}

/* ============================================================
   V2 CONTRACTS — patients, calibration, protocols, normative,
   compensation, persistence. Additive; frozen at Phase 0.
   ============================================================ */

/* ---------- Patient & demographics ---------- */

export type Sex = 'male' | 'female' | 'other'

export interface PatientInput {
  ref: string
  name?: string | null
  age?: number | null
  sex?: Sex | null
}

export interface PatientRecord extends PatientInput {
  id: number
  created_at: number
}

/* ---------- Calibration (Part B) ---------- */

/** Neutral-zero capture: this patient's anatomical zero per movement. */
export interface NeutralCapture {
  /** Neutral angle offset (deg) keyed by movement id. Applied as angle−offset. */
  anglesById: Record<string, number>
  /** Baseline posture metrics at neutral (cva, shoulderLevel, pelvicTilt…). */
  postureBaseline: Record<string, number>
  capturedAt: number
  /** 0..1 quality of the neutral capture (visibility + stillness). */
  confidence: number
}

/** Automatic metric scale from anthropometric references — no user input. */
export interface ScaleEstimate {
  /** Multiply MediaPipe world units by this to get metres. */
  metersPerWorldUnit: number
  /** Estimated biacromial (shoulder) width in metres, if derivable. */
  biacromialM: number | null
  confidence: number
  method: 'anthropometric' | 'default'
}

/** Camera pose estimated from the neutral capture (perspective correction). */
export interface CameraGeometry {
  /** Estimated camera pitch relative to the patient's up axis (deg). */
  tiltDeg: number
  /** Camera height as a fraction of patient height (0=floor, 1=head). */
  heightRatio: number
  confidence: number
}

/** Front+side reference poses → personalised body frame + facing side. */
export interface MultiViewReference {
  front: PoseResult | null
  side: PoseResult | null
  /** Which side of the patient faces the camera in side views. */
  dominantSide: 'left' | 'right' | null
}

export interface CalibrationState {
  neutral: NeutralCapture | null
  scale: ScaleEstimate | null
  camera: CameraGeometry | null
  reference: MultiViewReference | null
  /** True once the minimum (neutral) capture exists. Gates Start (skippable). */
  calibrated: boolean
  createdAt: number
}

/* ---------- Protocols (Part C) ---------- */

export interface ProtocolStep {
  movementId: string
  /** 'both' = bilateral flow: left then right, auto-paired. */
  side: Side | 'center' | 'both'
}

export interface Protocol {
  id: string
  label: string
  description: string
  steps: ProtocolStep[]
}

/* ---------- Normative & compensation config (Part D-analytics) ---------- */

export interface NormativeEntry {
  movementId: string
  sex: Sex | 'any'
  ageMin: number
  ageMax: number
  /** [min, max] normative ROM (deg) for this demographic band. */
  rom: [number, number]
}

export interface CompensationRule {
  id: string
  /** Movement ids this rule applies to. */
  movementIds: string[]
  label: string
  /**
   * Metric evaluated per frame during capture (implemented in
   * engine/analytics/compensation.ts).
   */
  metric:
    | 'trunk_lean_deg'
    | 'trunk_rotation_deg'
    | 'pelvic_hike_deg'
    | 'pelvic_drop_deg'
    | 'shoulder_hike_deg'
    | 'knee_valgus_deg'
  /** Fires when |metric| exceeds this (deg). */
  thresholdDeg: number
}

/* ---------- Settings (Part E) ---------- */

export interface OneEuroParams {
  minCutoff: number
  beta: number
  dCutoff: number
}

/** Renderer-owned settings (persisted in localStorage by the settings UI). */
export interface AppSettings {
  oneEuro: OneEuroParams
  /** Hold-to-measure: countdown before sampling + sampling window. */
  captureCountdownMs: number
  captureWindowMs: number
  captureMinSamples: number
  /** Joint angular velocity (deg/s) below which the joint counts as paused. */
  pauseVelocityDegS: number
  /** Segment-length deviation (fraction of running median) that drops a frame. */
  segmentSanityTolerance: number
  /** Show the "uncalibrated — reduced accuracy" gate before Start. */
  requireCalibration: boolean
}

export const DEFAULT_SETTINGS: AppSettings = {
  oneEuro: { minCutoff: 1.0, beta: 0.007, dCutoff: 1.0 },
  captureCountdownMs: 3000,
  captureWindowMs: 2000,
  captureMinSamples: 10,
  pauseVelocityDegS: 12,
  segmentSanityTolerance: 0.25,
  requireCalibration: true
}

/* ---------- Persistence (Part D-store, SQLite in main) ---------- */

export interface SessionRecord {
  id: number
  patient_id: number
  started_at: number
  ended_at: number | null
  duration_min: number
  notes: string
}

/** An observation as stored/read back — always has identity + timestamps. */
export interface ObservationRecord extends Observation {
  id: number
  session_id: number
  captured_at: number
}

export interface CalibrationRecord {
  id: number
  session_id: number
  calibration: CalibrationState
  created_at: number
}

/** One point of a cross-session trend for patient+movement(+side). */
export interface TrendPoint {
  session_id: number
  started_at: number
  rom_min: number
  rom_max: number
  excursion: number
  normative_pct: number | null
}

/**
 * Typed persistence surface exposed to the renderer as `window.api.db`.
 * Implemented in src/main/db (better-sqlite3), bridged over IPC.
 */
export interface DbApi {
  createPatient(input: PatientInput): Promise<PatientRecord>
  updatePatient(id: number, patch: Partial<PatientInput>): Promise<PatientRecord>
  listPatients(search?: string): Promise<PatientRecord[]>
  getPatient(id: number): Promise<PatientRecord | null>

  createSession(patientId: number, startedAt: number): Promise<SessionRecord>
  endSession(id: number, endedAt: number, durationMin: number, notes: string): Promise<void>
  listSessions(patientId: number): Promise<SessionRecord[]>

  saveObservation(sessionId: number, obs: Observation): Promise<ObservationRecord>
  updateObservation(id: number, patch: Partial<Observation>): Promise<void>
  deleteObservation(id: number): Promise<void>
  listObservations(sessionId: number): Promise<ObservationRecord[]>

  saveCalibration(sessionId: number, cal: CalibrationState): Promise<number>
  getLatestCalibration(patientId: number): Promise<CalibrationRecord | null>

  /** Cross-session trend for a patient+movement label (+optional side). */
  getTrend(patientId: number, movement: string, side: Side | null): Promise<TrendPoint[]>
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
  modelPath: 'app:model-path',
  /* ---- V2: persistence (one channel per DbApi method) ---- */
  dbCreatePatient: 'db:create-patient',
  dbUpdatePatient: 'db:update-patient',
  dbListPatients: 'db:list-patients',
  dbGetPatient: 'db:get-patient',
  dbCreateSession: 'db:create-session',
  dbEndSession: 'db:end-session',
  dbListSessions: 'db:list-sessions',
  dbSaveObservation: 'db:save-observation',
  dbUpdateObservation: 'db:update-observation',
  dbDeleteObservation: 'db:delete-observation',
  dbListObservations: 'db:list-observations',
  dbSaveCalibration: 'db:save-calibration',
  dbGetLatestCalibration: 'db:get-latest-calibration',
  dbGetTrend: 'db:get-trend',
  /* ---- V2: explicit user exports (the ONLY pixel path out, doctor-initiated) ---- */
  saveSnapshot: 'export:save-snapshot',
  printReportPdf: 'export:print-report-pdf'
} as const

/** Shape of `window.api` exposed by preload. */
export interface RendererApi {
  listSources(): Promise<CaptureSource[]>
  getPermissionStatus(): Promise<PermissionStatus>
  openPrivacySettings(): Promise<void>
  relaunch(): void
  /** Absolute file path (or file:// URL) to the bundled pose model. */
  getModelPath(): Promise<string>
  /* ---- V2 ---- */
  /** Typed persistence surface (SQLite in main). */
  db: DbApi
  /**
   * Save an annotated snapshot PNG via a native save dialog. Explicit
   * doctor action only (§12 stays intact: no automatic frame persistence).
   * Returns the saved path, or null if the dialog was cancelled.
   */
  saveSnapshot(pngDataUrl: string, suggestedName: string): Promise<string | null>
  /** Print the current window to a PDF via a native save dialog. */
  printReportPdf(suggestedName: string): Promise<string | null>
}

declare global {
  interface Window {
    api: RendererApi
  }
}
