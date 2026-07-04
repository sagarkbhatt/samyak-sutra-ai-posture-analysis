/* ============================================================
   Cross-component contracts for the renderer.
   Agents 4 (ui), 5 (overlay) and 6 (session) build against these
   so final composition is a wire-up, not a rewrite. Foundation-owned.
   ============================================================ */
import type {
  AppSettings,
  CalibrationState,
  CropRect,
  MovementDef,
  Observation,
  PatientInput,
  PatientRecord,
  Protocol,
  SessionState,
  Side,
  TrendPoint
} from './types'
import type { CaptureOutcome, FrameAnalysis } from './pipeline'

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
  /* ---- V2 additive ---- */
  /** Session calibration; applied to angles when present. */
  calibration?: CalibrationState | null
  /** Accuracy settings (One-Euro params, capture windows, gates). */
  settings?: AppSettings
  /** Fired when an armed hold-to-measure capture completes. */
  onCapture?: (outcome: CaptureOutcome, analysis: FrameAnalysis) => void
}

export interface CaptureLoopHandle {
  stop(): void
  /** Reset ROM min/max/reps when a new movement/session starts. */
  resetRom(): void
  /* ---- V2 additive ---- */
  /** Arm a hold-to-measure capture (countdown → sample → onCapture). */
  beginCapture(): void
  cancelCapture(): void
  /** Swap calibration mid-loop (after the wizard finishes). */
  setCalibration(cal: CalibrationState | null): void
  /** Apply new accuracy settings without restarting the loop. */
  setSettings(settings: AppSettings): void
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

/* ============================================================
   V2 CONTRACTS — workflow (WS5) + shell/report/settings (WS6)
   component surfaces. Frozen Phase 0; integration wires them.
   ============================================================ */

/* ---- WS5: session store V2 (explicit multi-capture workflow) ---- */

/** Live protocol-runner state held by the session store. */
export interface ProtocolRun {
  protocol: Protocol
  /** Index into protocol.steps; a 'both' step visits left then right. */
  stepIndex: number
  /** Pending half of a 'both' step: measure this side next. */
  pendingSide: Side | 'center' | null
  done: boolean
}

/**
 * V2 session surface. Unlike V1's logObservation (dedupe/replace), captures
 * APPEND — multiple observations per movement (pre/post, best-of-3).
 */
export interface SessionApiV2 extends SessionApi {
  /** Append an explicit hold-to-measure capture (never replaces). */
  appendObservation(obs: Observation): void
  deleteObservation(index: number): void
  reorderObservation(from: number, to: number): void
  setObservationNote(index: number, note: string): void

  /** Active patient (persisted via window.api.db at integration). */
  patient: PatientRecord | null
  setPatient(p: PatientRecord | null): void

  /** Session calibration (from the wizard). */
  calibration: CalibrationState | null
  setCalibration(cal: CalibrationState | null): void

  /** Protocol runner. */
  protocolRun: ProtocolRun | null
  startProtocol(protocol: Protocol): void
  advanceProtocol(): void
  stopProtocol(): void
}

/* ---- WS5: workflow components ---- */

/** The explicit "Capture observation" control + hold-to-measure feedback. */
export interface CaptureControlProps {
  analysis: FrameAnalysis | null
  selection: ActiveSelection | null
  sessionRunning: boolean
  onBeginCapture(): void
  onCancelCapture(): void
}

/** Live observation list panel: review / note / delete / reorder / re-measure. */
export interface ObservationListProps {
  observations: Observation[]
  onDelete(index: number): void
  onReorder(from: number, to: number): void
  onEditNote(index: number, note: string): void
  /** Re-measure: re-select this observation's movement+side. */
  onRemeasure(index: number): void
  /** Export an annotated snapshot for this observation (explicit). */
  onSnapshot?(index: number): void
}

/** Guided protocol flow (auto-advance batteries). */
export interface ProtocolRunnerProps {
  protocols: Protocol[]
  run: ProtocolRun | null
  onStart(protocol: Protocol): void
  onAdvance(): void
  onStop(): void
}

/* ---- WS6: calibration wizard / demographics / settings / report ---- */

export interface CalibrationWizardProps {
  /** Latest live frame while the wizard is open (neutral capture needs it). */
  analysis: FrameAnalysis | null
  initial: CalibrationState | null
  /** Resolve with the captured state; null = skipped ("reduced accuracy"). */
  onDone(state: CalibrationState | null): void
  onCancel(): void
}

export interface PatientPanelProps {
  patients: PatientRecord[]
  active: PatientRecord | null
  onSelect(p: PatientRecord | null): void
  onCreate(input: PatientInput): void
  onUpdate(id: number, patch: Partial<PatientInput>): void
  onSearch(query: string): void
}

export interface SettingsPanelProps {
  settings: AppSettings
  onChange(patch: Partial<AppSettings>): void
  onResetDefaults(): void
  onClose(): void
}

/** Enhanced report: narrative + normative/asymmetry tables + trends + PDF. */
export interface ReportViewProps {
  session: SessionState
  patient: PatientRecord | null
  calibration: CalibrationState | null
  /** Trend per movement label, when history exists. */
  trends: Record<string, TrendPoint[]>
  onEditObservation(index: number, patch: Partial<Observation>): void
  onEditNotes(notes: string): void
  onExportPdf(): void
  onClose(): void
}
