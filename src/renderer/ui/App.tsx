/* ============================================================
   App — top-level composition & app state machine (Agent 4).

   Gating order (§8.1–8.4, §12, §14):
     'permission' -> 'source' -> 'crop' -> 'ready' (selection + session)
     ...with 'summary' shown when the session ends.

   Holds the shared renderer state: chosen CaptureSource, the desktop
   MediaStream + cropped <video>, the CropRect, and the ActiveSelection.
   ============================================================ */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CaptureSource, CropRect, Observation, PermissionStatus } from '@shared/types'
import type { ActiveSelection, CaptureLoopHandle } from '@shared/ui-contracts'
import type { FrameAnalysis } from '@shared/pipeline'
import { Shell } from './Shell'
import { SourcePicker } from './SourcePicker'
import { CropBox } from './CropBox'
import { RegionMovementSelector } from './RegionMovementSelector'
import { SessionControls } from './SessionControls'
import { LiveReadouts, OverlayCanvas, startCaptureLoop } from '@renderer/overlay'
import { SessionProvider, SummaryScreen, useSession } from '@renderer/session'
import './App.css'

/** Build a loggable Observation from the current selection + latest frame. */
function toObservation(sel: ActiveSelection, a: FrameAnalysis): Observation {
  const m = sel.movement
  const isPosture = m.kind === 'posture'
  const obs: Observation = {
    region: m.region,
    side: sel.side === 'center' ? null : sel.side,
    movement: m.label,
    plane: m.plane,
    view_used: a.view.view,
    reps: a.rom.reps,
    rom_min: Math.round(a.rom.minDeg),
    rom_max: Math.round(a.rom.maxDeg),
    excursion: Math.round(a.rom.excursionDeg),
    target_rom: m.targetRom,
    reliability: a.gate.reliability,
    quality_flags: a.gate.usable ? [] : ['view-mismatch']
  }
  if (isPosture && a.activeAngleDeg != null) obs.posture_value = Math.round(a.activeAngleDeg)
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

  // Live cropped <video> handed to overlay/loop, and latest analysis frame.
  const liveVideoRef = useRef<HTMLVideoElement>(null)
  const [analysis, setAnalysis] = useState<FrameAnalysis | null>(null)
  const [modelPath, setModelPath] = useState<string | null>(null)
  // Refs mirror state so the capture-loop / logging closures never go stale.
  const loopRef = useRef<CaptureLoopHandle | null>(null)
  const analysisRef = useRef<FrameAnalysis | null>(null)
  const selectionRef = useRef<ActiveSelection | null>(null)
  selectionRef.current = selection
  const sessionActiveRef = useRef(false)

  // The pose model ships in the renderer's public dir so it loads over the same
  // origin as the renderer in both dev (http://localhost) and packaged (file://)
  // builds. (A file:// path from the main process can't be fetched by the dev
  // http origin — that previously left the engine uninitialised.)
  useEffect(() => {
    setModelPath(new URL('models/pose_landmarker_full.task', document.baseURI).href)
  }, [])

  /** Log the currently-tracked movement as an observation (dedup by
   *  region+side+movement is handled in the session store). */
  const logCurrent = useCallback(() => {
    const sel = selectionRef.current
    const a = analysisRef.current
    if (sel && a && a.pose.present) session.logObservation(toObservation(sel, a))
  }, [session])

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
  }, [gate, stream])

  // Run the capture -> pose -> analysis loop while on the ready stage.
  // Restarts when the source stream, crop, movement selection or model change.
  useEffect(() => {
    const video = liveVideoRef.current
    // Skeleton should render as soon as we're capturing — a movement selection
    // is NOT required (the loop draws the pose regardless; selection only adds
    // ROM measurement). Waiting for a selection previously left the stage blank.
    if (gate !== 'ready' || !video || !stream || !modelPath) return

    const handle = startCaptureLoop({
      video,
      crop,
      selection,
      modelPath,
      onFrame: (a) => {
        analysisRef.current = a
        setAnalysis(a)
      }
    })
    loopRef.current = handle
    return () => {
      handle.stop()
      loopRef.current = null
      setAnalysis(null)
      analysisRef.current = null
    }
  }, [gate, stream, crop, selection, modelPath])

  // Session lifecycle side-effects: reset ROM on start; log + summarise on end.
  const prevStatusRef = useRef(session.state.status)
  useEffect(() => {
    const prev = prevStatusRef.current
    const status = session.state.status
    prevStatusRef.current = status
    if (status === 'running' && prev !== 'paused') loopRef.current?.resetRom()
    if (status === 'ended') {
      logCurrent()
      setGate('summary')
    }
  }, [session.state.status, logCurrent])

  // Log the outgoing movement (if any) before switching, mid-session.
  const handleSelectionChange = useCallback(
    (next: ActiveSelection | null) => {
      if (sessionActiveRef.current) logCurrent()
      setSelection(next)
      loopRef.current?.resetRom()
    },
    [logCurrent]
  )

  // Cleanup on unmount.
  useEffect(() => {
    return () => stream?.getTracks().forEach((t) => t.stop())
  }, [stream])

  /* ---- Header live-state ---- */
  const running = session.state.status === 'running'
  const live = gate === 'ready' && stream ? (running ? 'live' : 'warn') : 'off'
  const liveLabel =
    gate === 'ready' && stream
      ? running
        ? 'Analysing'
        : 'Preview'
      : 'No live view'

  const sessionActive = session.state.status === 'running' || session.state.status === 'paused'
  sessionActiveRef.current = sessionActive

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
      <SummaryScreen
        session={session.state}
        onEditObservation={session.editObservation}
        onEditNotes={session.setNotes}
        onEditPatientRef={session.setPatientRef}
        onClose={() => {
          session.reset()
          setGate('ready')
        }}
      />
    )
  } else {
    // 'ready' — cropped live video + overlay mount.
    stage = (
      <div className="stage-live">
        <video className="stage-video" ref={liveVideoRef} playsInline />
        {/* INTEGRATION: OverlayCanvas from @renderer/overlay draws landmarks/ROM. */}
        <OverlayCanvas video={liveVideoRef.current} crop={crop} analysis={analysis} selection={selection} />
        <button className="btn btn-ghost stage-recrop" onClick={handleRecrop} disabled={sessionActive}>
          Re-crop
        </button>
      </div>
    )
  }

  /* ---- Left control panel (only after permission granted) ---- */
  const panel =
    gate === 'ready' || gate === 'summary' ? (
      <>
        <div className="panel-block">
          <span className="panel-section-title">Session</span>
          <SessionControls
            session={session}
            canStart={selection != null}
            onElapsed={setTimerSec}
          />
        </div>
        <div className="panel-divider" />
        <RegionMovementSelector
          selection={selection}
          onChange={handleSelectionChange}
          disabled={sessionActive}
        />
        <div className="panel-divider" />
        {/* INTEGRATION: LiveReadouts from @renderer/overlay. */}
        <LiveReadouts analysis={analysis} selection={selection} sessionTimerSec={timerSec} />
      </>
    ) : undefined

  return <Shell permission={permission} live={live} liveLabel={liveLabel} panel={panel} stage={stage} />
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
