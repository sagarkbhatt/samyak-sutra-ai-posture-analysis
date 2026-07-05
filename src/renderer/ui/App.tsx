/* ============================================================
   App — top-level composition & app state machine (Agent 4 · V2 integration).

   Gating order (§8.1–8.4, §12, §14):
     'permission' -> 'source' -> 'crop' -> 'ready' (selection + session)
     ...with 'summary' (the enhanced ReportView) shown when a session ends.

   This is the one cross-cutting seam no single workstream owned. It wires:
     • settings   (WS6 settingsStorage) → the capture loop's accuracy params
     • patients   (WS4 db) → PatientPanel → normative age/sex adjustment
     • calibration(WS2 wizard) → the loop + session store + SQLite
     • capture    (WS1 hold-to-measure) → explicit Observation + WS3 analytics
                   → session store (append) → SQLite
     • report     (WS6 ReportView) → cross-session trends + PDF export

   Live pixels never leave the renderer; the only paths out are the
   doctor-initiated snapshot / PDF exports in the main process (§12).
   ============================================================ */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type {
  AppSettings,
  CalibrationState,
  CaptureSource,
  CropRect,
  Observation,
  PatientInput,
  PatientRecord,
  PermissionStatus,
  Side,
  TrendPoint
} from '@shared/types'
import type { ActiveSelection, CaptureLoopHandle } from '@shared/ui-contracts'
import type { CaptureOutcome, FrameAnalysis } from '@shared/pipeline'
import { compensationsFor, MOVEMENTS } from '@shared/config/config'
import { computeAsymmetry, computeNormative } from '@engine/analytics'
import { LiveReadouts, OverlayCanvas, startCaptureLoop } from '@renderer/overlay'
import { CaptureControl, ObservationList, SessionProvider, useSession } from '@renderer/session'
import { ReportView } from '@renderer/report'
import { Shell } from './Shell'
import { SourcePicker } from './SourcePicker'
import { CropBox } from './CropBox'
import { RegionMovementSelector } from './RegionMovementSelector'
import { SessionControls } from './SessionControls'
import { PatientPanel } from './PatientPanel'
import { SettingsPanel } from './SettingsPanel'
import { CalibrationWizard } from './CalibrationWizard'
import { clearSettings, loadSettings, saveSettings } from './settingsStorage'
import './App.css'

/**
 * Style the cropped-tile viewport + the video inside it so the crop region
 * (in video pixels) fills the viewport. The viewport takes the crop's aspect
 * ratio; the video is oversized and translated (percentages of ITS OWN size, so
 * no layout measurement is needed) so only the crop shows. The OverlayCanvas
 * then draws its [0,1] landmark coords directly onto the viewport, aligned.
 */
function cropDisplayStyle(
  crop: CropRect | null,
  dims: { w: number; h: number } | null,
  stage: { w: number; h: number } | null
): { viewport: CSSProperties; video: CSSProperties } {
  if (
    !crop || !dims || !stage ||
    crop.width <= 0 || crop.height <= 0 || dims.w <= 0 || dims.h <= 0 || stage.w <= 0 || stage.h <= 0
  ) {
    return { viewport: {}, video: { width: '100%', height: '100%', objectFit: 'contain' } }
  }
  const { w: vw, h: vh } = dims
  // Contain the crop's aspect ratio within the available stage area.
  const scale = Math.min(stage.w / crop.width, stage.h / crop.height)
  const vpW = Math.round(crop.width * scale)
  const vpH = Math.round(crop.height * scale)
  return {
    viewport: { width: `${vpW}px`, height: `${vpH}px` },
    video: {
      position: 'absolute',
      top: 0,
      left: 0,
      // Oversize the video so the crop region exactly fills the viewport, then
      // shift it (percentages of the video's own box → no measurement needed).
      width: `${(vw / crop.width) * 100}%`,
      height: `${(vh / crop.height) * 100}%`,
      maxWidth: 'none',
      maxHeight: 'none',
      objectFit: 'fill',
      transformOrigin: 'top left',
      transform: `translate(${(-crop.x / vw) * 100}%, ${(-crop.y / vh) * 100}%)`
    }
  }
}

/**
 * Build a loggable Observation from an explicit hold-to-measure capture: the
 * aggregated CaptureOutcome (WS1) + the frame it landed on + the WS3 analytics
 * (normative vs age/sex band, bilateral asymmetry vs a prior opposite side,
 * compensation flags from the rules configured for this movement).
 */
function toObservationFromCapture(
  sel: ActiveSelection,
  outcome: CaptureOutcome,
  a: FrameAnalysis,
  patient: PatientRecord | null,
  calibration: CalibrationState | null,
  priorObservations: Observation[]
): Observation {
  const m = sel.movement
  const isPosture = m.kind === 'posture'
  const side: Side | null = sel.side === 'center' ? null : sel.side

  // Compensation flags: a configured rule fires when its metric magnitude on
  // the captured end-range frame exceeds the rule threshold.
  const rules = compensationsFor(m.id)
  const comp = a.compensation ?? {}
  const compensation_flags: string[] = []
  for (const rule of rules) {
    const v = comp[rule.id]
    if (v != null && Math.abs(v) > rule.thresholdDeg) compensation_flags.push(rule.id)
  }

  const obs: Observation = {
    region: m.region,
    side,
    movement: m.label,
    plane: m.plane,
    view_used: a.view.view,
    reps: a.rom.reps,
    rom_min: Math.round(a.rom.minDeg),
    rom_max: Math.round(a.rom.maxDeg),
    excursion: Math.round(a.rom.excursionDeg),
    target_rom: m.targetRom,
    reliability: a.gate.reliability,
    quality_flags: a.gate.usable ? [] : ['view-mismatch'],
    captured_at: Date.now(),
    confidence: outcome.confidence,
    sample_count: outcome.sampleCount,
    calibrated: calibration?.calibrated ?? false,
    compensation_flags
  }
  if (isPosture) obs.posture_value = Math.round(outcome.valueDeg)

  // Normative comparison (age/sex-adjusted). Posture readings return nulls.
  const norm = computeNormative(obs, m, patient?.age ?? null, patient?.sex ?? null)
  obs.normative_pct = norm.pct
  obs.normative_deficit = norm.deficitDeg

  // Bilateral asymmetry vs the most recent opposite-side capture of the same
  // movement in this session (null when unpaired or centre-line).
  if (side === 'left' || side === 'right') {
    const opp = side === 'left' ? 'right' : 'left'
    const pair = [...priorObservations]
      .reverse()
      .find((o) => o.movement === m.label && o.region === m.region && o.side === opp)
    if (pair) {
      const left = side === 'left' ? obs : pair
      const right = side === 'left' ? pair : obs
      obs.asymmetry_pct = computeAsymmetry(left, right)
    }
  }

  return obs
}

type Gate = 'permission' | 'source' | 'crop' | 'ready' | 'summary'

/** Get a desktop MediaStream for the chosen source via Electron's
 *  desktopCapturer pattern (chromeMediaSource:'desktop' + sourceId). */
async function getDesktopStream(source: CaptureSource): Promise<MediaStream> {
  // The desktop constraints are non-standard Chrome/Electron extensions.
  const constraints = {
    audio: false,
    video: {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: source.id,
        maxWidth: 3840,
        maxHeight: 2160
      }
    }
  } as unknown as MediaStreamConstraints
  return navigator.mediaDevices.getUserMedia(constraints)
}

/** Fetch cross-session trends for the report: one series per distinct movement
 *  label, keyed the way ReportView's sparklines expect. Best-effort. */
async function loadTrends(
  patientId: number,
  observations: Observation[]
): Promise<Record<string, TrendPoint[]>> {
  const out: Record<string, TrendPoint[]> = {}
  const seen = new Set<string>()
  for (const o of observations) {
    if (seen.has(o.movement)) continue
    seen.add(o.movement)
    try {
      const pts = await window.api.db.getTrend(patientId, o.movement, o.side)
      if (pts.length > 0) out[o.movement] = pts
    } catch {
      /* trends are a nicety — a DB hiccup must not break the report */
    }
  }
  return out
}

function AppInner(): JSX.Element {
  const session = useSession()

  const [permission, setPermission] = useState<PermissionStatus>('unknown')
  const [gate, setGate] = useState<Gate>('permission')

  const [source, setSource] = useState<CaptureSource | null>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [crop, setCrop] = useState<CropRect | null>(null)
  const [selection, setSelection] = useState<ActiveSelection | null>(null)
  const [timerSec, setTimerSec] = useState(0)
  const [streamError, setStreamError] = useState<string | null>(null)

  // V2 app-level state.
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings())
  const [patients, setPatients] = useState<PatientRecord[]>([])
  const [modalOpen, setModalOpen] = useState<'settings' | 'calibration' | null>(null)
  const [trends, setTrends] = useState<Record<string, TrendPoint[]>>({})

  // Live cropped <video> handed to overlay/loop, and latest analysis frame.
  const liveVideoRef = useRef<HTMLVideoElement>(null)
  const [analysis, setAnalysis] = useState<FrameAnalysis | null>(null)
  const [videoDims, setVideoDims] = useState<{ w: number; h: number } | null>(null)
  const [stageDims, setStageDims] = useState<{ w: number; h: number } | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const [modelPath, setModelPath] = useState<string | null>(null)

  // Refs mirror state so the capture-loop / capture closures never go stale
  // (and so the loop needn't restart when settings / calibration / patient
  // change — those swap live via the handle).
  const loopRef = useRef<CaptureLoopHandle | null>(null)
  const analysisRef = useRef<FrameAnalysis | null>(null)
  const selectionRef = useRef<ActiveSelection | null>(null)
  const settingsRef = useRef(settings)
  const calibrationRef = useRef<CalibrationState | null>(session.calibration)
  const patientRef = useRef<PatientRecord | null>(session.patient)
  const observationsRef = useRef<Observation[]>(session.state.observations)
  const sessionDbIdRef = useRef<number | null>(null)
  const sessionActiveRef = useRef(false)
  selectionRef.current = selection
  settingsRef.current = settings
  calibrationRef.current = session.calibration
  patientRef.current = session.patient
  observationsRef.current = session.state.observations

  // The pose model ships in the renderer's public dir so it loads over the same
  // origin as the renderer in both dev (http://localhost) and packaged (file://)
  // builds. (A file:// path from the main process can't be fetched by the dev
  // http origin — that previously left the engine uninitialised.)
  useEffect(() => {
    setModelPath(new URL('models/pose_landmarker_full.task', document.baseURI).href)
  }, [])

  // Track the stage area so the cropped tile can be sized to contain the crop.
  useEffect(() => {
    if (gate !== 'ready') return
    const el = stageRef.current
    if (!el) return
    const measure = (): void => setStageDims({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [gate])

  /* ---- Gate 1: permission (§12) ---- */
  const checkPermission = useCallback(async () => {
    const status = await window.api.getPermissionStatus()
    setPermission(status)
    setGate((g) => {
      if (status === 'granted') return g === 'permission' ? 'source' : g
      return 'permission'
    })
    return status
  }, [])

  useEffect(() => {
    void checkPermission()
  }, [checkPermission])

  /* ---- Patients (WS4 db) ---- */
  const refreshPatients = useCallback(async (search?: string) => {
    try {
      setPatients(await window.api.db.listPatients(search))
    } catch {
      /* DB unavailable (e.g. before main is ready) — leave the list as-is */
    }
  }, [])

  useEffect(() => {
    if (permission === 'granted') void refreshPatients()
  }, [permission, refreshPatients])

  const handleCreatePatient = useCallback(
    async (input: PatientInput) => {
      try {
        const created = await window.api.db.createPatient(input)
        await refreshPatients()
        session.setPatient(created)
      } catch {
        /* surfaced by the empty list; non-fatal */
      }
    },
    [refreshPatients, session]
  )

  const handleUpdatePatient = useCallback(
    async (id: number, patch: Partial<PatientInput>) => {
      try {
        const updated = await window.api.db.updatePatient(id, patch)
        await refreshPatients()
        if (session.patient?.id === id) session.setPatient(updated)
      } catch {
        /* non-fatal */
      }
    },
    [refreshPatients, session]
  )

  /* ---- Gate transitions ---- */
  const handleSelectSource = useCallback(async (s: CaptureSource) => {
    setStreamError(null)
    try {
      // Replace any previous stream.
      setStream((prev) => {
        prev?.getTracks().forEach((t) => t.stop())
        return prev
      })
      const ms = await getDesktopStream(s)
      setSource(s)
      setStream(ms)
      setCrop(null)
      setGate('crop')
    } catch (e) {
      setStreamError(e instanceof Error ? e.message : 'Could not start capturing that source.')
    }
  }, [])

  const handleCropConfirm = useCallback((rect: CropRect) => {
    setCrop(rect)
    setGate('ready')
  }, [])

  const handleRecrop = useCallback(() => setGate('crop'), [])

  const handleChangeSource = useCallback(() => {
    stream?.getTracks().forEach((t) => t.stop())
    setStream(null)
    setSource(null)
    setCrop(null)
    setGate('source')
  }, [stream])

  // Attach live stream to the ready-stage video.
  useEffect(() => {
    if (gate !== 'ready') return
    const v = liveVideoRef.current
    if (!v || !stream) return
    v.srcObject = stream
    v.muted = true
    void v.play().catch(() => undefined)
    // Capture intrinsic dimensions (needed to size the crop tile). If metadata
    // is already loaded (e.g. after HMR), read it now; else wait for the event.
    const readDims = (): void => {
      if (v.videoWidth > 0) setVideoDims({ w: v.videoWidth, h: v.videoHeight })
    }
    readDims()
    v.addEventListener('loadedmetadata', readDims)
    return () => v.removeEventListener('loadedmetadata', readDims)
  }, [gate, stream])

  /** Build + append + persist an explicit capture (called by the loop). */
  const handleCapture = useCallback(
    (outcome: CaptureOutcome, a: FrameAnalysis) => {
      const sel = selectionRef.current
      if (!sel || !a.pose.present) return
      const obs = toObservationFromCapture(
        sel,
        outcome,
        a,
        patientRef.current,
        calibrationRef.current,
        observationsRef.current
      )
      session.appendObservation(obs)
      const dbId = sessionDbIdRef.current
      if (dbId != null) {
        void window.api.db.saveObservation(dbId, obs).catch(() => undefined)
      }
    },
    [session]
  )
  // Keep a stable indirection so the loop needn't be recreated when the
  // capture closure changes (it reads live state through refs anyway).
  const handleCaptureRef = useRef(handleCapture)
  handleCaptureRef.current = handleCapture

  // Run the capture -> pose -> analysis loop while on the ready stage.
  // Restarts when the source stream, crop, movement selection or model change;
  // settings / calibration swap live through the handle (no restart).
  useEffect(() => {
    const video = liveVideoRef.current
    // Skeleton should render as soon as we're capturing — a movement selection
    // is NOT required (the loop draws the pose + derived skeleton regardless;
    // selection only adds ROM measurement).
    if (gate !== 'ready' || !video || !stream || !modelPath) return

    const handle = startCaptureLoop({
      video,
      crop,
      selection,
      modelPath,
      settings: settingsRef.current,
      calibration: calibrationRef.current,
      onFrame: (a) => {
        analysisRef.current = a
        setAnalysis(a)
      },
      onCapture: (outcome, a) => handleCaptureRef.current(outcome, a)
    })
    loopRef.current = handle
    return () => {
      handle.stop()
      loopRef.current = null
      setAnalysis(null)
      analysisRef.current = null
    }
  }, [gate, stream, crop, selection, modelPath])

  // Live-apply settings / calibration to the running loop without a restart.
  useEffect(() => {
    loopRef.current?.setSettings(settings)
  }, [settings])
  useEffect(() => {
    loopRef.current?.setCalibration(session.calibration)
  }, [session.calibration])

  // Session lifecycle side-effects: on start reset ROM + open a DB session row;
  // on end close the DB row, fetch trends, and show the report.
  const prevStatusRef = useRef(session.state.status)
  useEffect(() => {
    const prev = prevStatusRef.current
    const status = session.state.status
    prevStatusRef.current = status

    if (status === 'running' && prev !== 'paused') {
      loopRef.current?.resetRom()
      // Open a persisted session for the active patient (in-memory only when
      // no patient is selected — persistence is per-patient).
      const patient = patientRef.current
      const startedAt = session.state.startedAt ?? Date.now()
      if (patient) {
        void (async () => {
          try {
            const rec = await window.api.db.createSession(patient.id, startedAt)
            sessionDbIdRef.current = rec.id
            const cal = calibrationRef.current
            if (cal?.calibrated) await window.api.db.saveCalibration(rec.id, cal)
          } catch {
            sessionDbIdRef.current = null
          }
        })()
      } else {
        sessionDbIdRef.current = null
      }
    }

    if (status === 'ended') {
      const dbId = sessionDbIdRef.current
      const patient = patientRef.current
      const obs = observationsRef.current
      if (dbId != null) {
        void window.api.db
          .endSession(dbId, Date.now(), session.state.durationMin, session.state.notes)
          .catch(() => undefined)
      }
      if (patient) {
        void loadTrends(patient.id, obs).then(setTrends)
      } else {
        setTrends({})
      }
      setGate('summary')
    }
  }, [session.state.status, session.state.startedAt, session.state.durationMin, session.state.notes])

  // Manual movement switch: just re-point the loop; captures are explicit now
  // (no auto-logging on switch — that was V1's implicit model).
  const handleSelectionChange = useCallback((next: ActiveSelection | null) => {
    setSelection(next)
    loopRef.current?.resetRom()
  }, [])

  // Re-measure from the observation list: re-select that movement + side.
  // Observations carry the human label; labels are unique within a region.
  const handleRemeasure = useCallback((index: number) => {
    const o = observationsRef.current[index]
    if (!o) return
    const movement = MOVEMENTS.find((m) => m.region === o.region && m.label === o.movement)
    if (!movement) return
    setSelection({ movement, side: o.side ?? 'center' })
    loopRef.current?.resetRom()
  }, [])

  // Export an annotated snapshot for an observation (explicit doctor action —
  // the only pixel path out, §12). Renders the current overlay+frame to a PNG.
  const handleSnapshot = useCallback(async (index: number) => {
    const o = observationsRef.current[index]
    const png = captureStagePng()
    if (!o || !png) return
    const name = `${o.movement.replace(/\s+/g, '-').toLowerCase()}-${o.side ?? 'center'}.png`
    try {
      await window.api.saveSnapshot(png, name)
    } catch {
      /* dialog cancelled / write failed — non-fatal */
    }
  }, [])

  // Cleanup on unmount.
  useEffect(() => {
    return () => stream?.getTracks().forEach((t) => t.stop())
  }, [stream])

  /* ---- Header live-state ---- */
  const running = session.state.status === 'running'
  const live = gate === 'ready' && stream ? (running ? 'live' : 'warn') : 'off'
  const liveLabel =
    gate === 'ready' && stream ? (running ? 'Analysing' : 'Preview') : 'No live view'

  const sessionActive = session.state.status === 'running' || session.state.status === 'paused'
  sessionActiveRef.current = sessionActive

  const calibrated = session.calibration?.calibrated ?? false
  const needsCalibration = settings.requireCalibration && !calibrated

  /* ---- Calibration wizard done / skip ---- */
  const handleCalibrationDone = useCallback(
    (state: CalibrationState | null) => {
      session.setCalibration(state)
      loopRef.current?.setCalibration(state)
      const dbId = sessionDbIdRef.current
      if (state?.calibrated && dbId != null) {
        void window.api.db.saveCalibration(dbId, state).catch(() => undefined)
      }
      setModalOpen(null)
    },
    [session]
  )

  /* ---- Stage content per gate ---- */
  let stage: JSX.Element
  if (gate === 'permission') {
    stage = (
      <PermissionGate
        status={permission}
        onRecheck={checkPermission}
        onContinue={() => setGate('source')}
      />
    )
  } else if (gate === 'source') {
    stage = (
      <div style={{ width: '100%', display: 'grid', placeItems: 'center' }}>
        <SourcePicker onSelect={(s) => void handleSelectSource(s)} selectedId={source?.id} />
        {streamError && (
          <p style={{ color: 'var(--danger)', marginTop: 'var(--s3)', fontSize: 'var(--text-sm)' }}>
            {streamError}
          </p>
        )}
      </div>
    )
  } else if (gate === 'crop' && stream) {
    stage = (
      <CropBox
        stream={stream}
        initialCrop={crop}
        onConfirm={handleCropConfirm}
        onCancel={handleChangeSource}
      />
    )
  } else if (gate === 'summary') {
    stage = (
      <ReportView
        session={session.state}
        patient={session.patient}
        calibration={session.calibration}
        trends={trends}
        onEditObservation={session.editObservation}
        onEditNotes={session.setNotes}
        onExportPdf={() => {
          const name = `samyak-report-${session.patient?.ref ?? 'session'}.pdf`
          void window.api.printReportPdf(name).catch(() => undefined)
        }}
        onClose={() => {
          session.reset()
          setGate('ready')
        }}
      />
    )
  } else {
    // 'ready' — show ONLY the cropped patient tile so what the doctor sees (and
    // screen-shares) matches exactly what the engine analyses, which makes the
    // skeleton overlay land on the body.
    const cropStyle = cropDisplayStyle(crop, videoDims, stageDims)
    stage = (
      <div className="stage-live" ref={stageRef} data-stage-capture>
        <div className="stage-crop-viewport" style={cropStyle.viewport}>
          <video
            className="stage-video"
            ref={liveVideoRef}
            playsInline
            style={cropStyle.video}
            onLoadedMetadata={(e) =>
              setVideoDims({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })
            }
          />
          <OverlayCanvas video={liveVideoRef.current} crop={crop} analysis={analysis} selection={selection} />
        </div>
        <button className="btn btn-ghost stage-recrop" onClick={handleRecrop} disabled={sessionActive}>
          Re-crop
        </button>
      </div>
    )
  }

  /* ---- Left control panel (only on the ready stage) ---- */
  const panel =
    gate === 'ready' ? (
      <>
        <PatientPanel
          patients={patients}
          active={session.patient}
          onSelect={session.setPatient}
          onCreate={(input) => void handleCreatePatient(input)}
          onUpdate={(id, patch) => void handleUpdatePatient(id, patch)}
          onSearch={(q) => void refreshPatients(q)}
        />
        <div className="panel-divider" />
        <div className="panel-block">
          <span className="panel-section-title">Session</span>
          {needsCalibration && (
            <button
              className="btn btn-ghost app-calib-nudge"
              onClick={() => setModalOpen('calibration')}
              title="Calibrate for higher accuracy (skippable)"
            >
              ⚠ Uncalibrated — reduced accuracy. Calibrate →
            </button>
          )}
          <SessionControls session={session} canStart={selection != null} onElapsed={setTimerSec} />
          <CaptureControl
            analysis={analysis}
            selection={selection}
            sessionRunning={running}
            onBeginCapture={() => loopRef.current?.beginCapture()}
            onCancelCapture={() => loopRef.current?.cancelCapture()}
          />
        </div>
        <div className="panel-divider" />
        {/* Movement stays switchable during a session — captures are explicit,
            so the doctor measures several movements in one recording. */}
        <RegionMovementSelector
          selection={selection}
          onChange={handleSelectionChange}
          disabled={false}
        />
        <div className="panel-divider" />
        <ObservationList
          observations={session.state.observations}
          onDelete={session.deleteObservation}
          onReorder={session.reorderObservation}
          onEditNote={session.setObservationNote}
          onRemeasure={handleRemeasure}
          onSnapshot={(i) => void handleSnapshot(i)}
        />
        <div className="panel-divider" />
        <LiveReadouts analysis={analysis} selection={selection} sessionTimerSec={timerSec} />
      </>
    ) : undefined

  const headerActions =
    gate === 'ready' ? (
      <>
        <button
          className={`btn btn-ghost app-header-btn${needsCalibration ? ' is-warn' : ''}`}
          onClick={() => setModalOpen('calibration')}
        >
          {calibrated ? 'Re-calibrate' : 'Calibrate'}
        </button>
        <button className="btn btn-ghost app-header-btn" onClick={() => setModalOpen('settings')}>
          Settings
        </button>
      </>
    ) : undefined

  return (
    <>
      <Shell
        permission={permission}
        live={live}
        liveLabel={liveLabel}
        panel={panel}
        stage={stage}
        patientName={session.patient?.name ?? session.patient?.ref ?? null}
        headerActions={headerActions}
      />
      {modalOpen === 'settings' && (
        <ModalScrim onClose={() => setModalOpen(null)}>
          <SettingsPanel
            settings={settings}
            onChange={(patch) => setSettings(saveSettings(patch))}
            onResetDefaults={() => setSettings(clearSettings())}
            onClose={() => setModalOpen(null)}
          />
        </ModalScrim>
      )}
      {modalOpen === 'calibration' && (
        <ModalScrim onClose={() => setModalOpen(null)}>
          <CalibrationWizard
            analysis={analysis}
            initial={session.calibration}
            onDone={handleCalibrationDone}
            onCancel={() => setModalOpen(null)}
          />
        </ModalScrim>
      )}
    </>
  )
}

/** Snapshot the live stage (video + overlay) to a PNG data URL, or null. */
function captureStagePng(): string | null {
  const stage = document.querySelector('[data-stage-capture] .stage-crop-viewport') as HTMLElement | null
  if (!stage) return null
  const video = stage.querySelector('video') as HTMLVideoElement | null
  const canvas = stage.querySelector('canvas') as HTMLCanvasElement | null
  if (!video || video.videoWidth === 0) return null
  const out = document.createElement('canvas')
  out.width = video.videoWidth
  out.height = video.videoHeight
  const ctx = out.getContext('2d')
  if (!ctx) return null
  try {
    ctx.drawImage(video, 0, 0, out.width, out.height)
    if (canvas) ctx.drawImage(canvas, 0, 0, out.width, out.height)
    return out.toDataURL('image/png')
  } catch {
    return null
  }
}

/** Simple centred modal scrim; click-outside / Esc closes. */
function ModalScrim({ children, onClose }: { children: JSX.Element; onClose: () => void }): JSX.Element {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="app-modal-scrim" role="dialog" aria-modal onClick={onClose}>
      <div className="app-modal-body" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  )
}

/* ---- Permission gate panel (§12) ---- */
function PermissionGate({
  status,
  onRecheck,
  onContinue
}: {
  status: PermissionStatus
  onRecheck: () => void
  onContinue: () => void
}): JSX.Element {
  return (
    <div className="perm-gate" role="dialog" aria-label="Screen recording permission">
      <div className="perm-icon" aria-hidden>
        ⧉
      </div>
      <h2>Allow screen recording</h2>
      <p>
        Samyak Sutra reads posture from your patient’s video window. macOS requires you to grant
        Screen Recording permission before it can see any window.
      </p>
      <ol>
        <li>Open Privacy &amp; Security settings below.</li>
        <li>
          Enable <strong>Samyak Sutra</strong> under Screen Recording.
          <em> (in development it is listed as “Electron”.)</em>
        </li>
        <li>Relaunch, or use “Continue anyway” below.</li>
      </ol>
      <div className="perm-gate-actions">
        <button className="btn btn-primary" onClick={() => void window.api.openPrivacySettings()}>
          Open Privacy Settings
        </button>
        <button className="btn btn-cta" onClick={() => window.api.relaunch()}>
          Relaunch
        </button>
      </div>
      <div className="perm-gate-actions">
        <button className="btn btn-ghost" onClick={onRecheck}>
          {status === 'denied' || status === 'restricted' ? 'Re-check permission' : 'Check again'}
        </button>
        <button className="btn btn-ghost" onClick={onContinue} title="Skip the check — capture may still work if permission is granted">
          Continue anyway →
        </button>
      </div>
      <p className="perm-hint">
        Already granted it but still stuck here? macOS can report a stale status for unsigned dev
        builds — click <strong>Continue anyway</strong>; if the window list appears, capture works.
      </p>
    </div>
  )
}

export function App(): JSX.Element {
  return (
    <SessionProvider>
      <AppInner />
    </SessionProvider>
  )
}
