/* ============================================================
   OverlayCanvas (Agent 5/WS5, §8.8, Plan Part E-overlay) — the skeleton
   + angle overlay drawn on top of the shared patient video.

   Draws, from `analysis.pose.screen` (normalised [0,1] of the crop):
     • the 33-point BlazePose skeleton — bones + joints, teal;
     • the DERIVED skeleton (analysis.derived) — neck (mid-ear→neck
       base), spine midline (mid-shoulder→mid-trunk→mid-hip) and pelvis
       center. BlazePose has no neck/spine points (the V1 regression);
       these render as dashed mint segments + ring points, visually
       distinct from — but consistent with — the raw skeleton. Points
       and segments drop out ONLY when their derived value is null
       (visibility-gated upstream in deriveSkeleton), never wholesale;
     • the active joint's angle arc + numeric readout at its vertex;
     • min / max badges for the active movement's ROM;
     • the hold-to-measure HUD (analysis.capture): countdown number
       inside a progress ring during 'countdown', a "Hold steady" cue
       with sample-fill progress during 'sampling', a flash confirmation
       on 'done' and a failure flash on 'failed'.

   Honest confidence (§8.6): when `analysis.gate.usable === false` the
   active-angle readout is drawn greyed (--gray-400) rather than in the
   confident teal — we never present an unsupported number as solid.

   `analysis === null` (no pose) renders nothing (canvas cleared).
   ============================================================ */
import { useEffect, useRef } from 'react'
import type { Landmark2D, PoseLandmark as PL } from '@shared/types'
import { PoseLandmark } from '@shared/types'
import type { CaptureProgress, DerivedSkeleton } from '@shared/pipeline'
import type { OverlayCanvasProps } from '@shared/ui-contracts'
import './OverlayCanvas.css'

/* --- HUD palette (mirrors tokens.css so canvas 2D can use literals) --- */
const SKELETON = '#4A9A9A' // --teal-light — high contrast over most video
const JOINT = '#F0FDF9' // --hud-fg
const ARC = '#F0FDF9'
const READOUT = '#F0FDF9'
const GREYED = '#9CA3AF' // --gray-400 (§8.6 unusable reading)
const HUD_LINE = 'rgba(15, 61, 61, 0.82)' // --hud-bg, for text backing
const MIN_BADGE = '#4A9A9A'
const MAX_BADGE = '#F59E0B' // --star, warm accent for peak
const DERIVED = '#C8EDE6' // --teal-bg-mid — derived skeleton, mint
const OK = '#16A34A' // --ok — capture confirmed
const DANGER = '#DC2626' // --danger — capture failed
const CTA = '#F97316' // --cta — sampling emphasis

/** BlazePose bone connections (index pairs), trunk + limbs + face outline. */
const BONES: ReadonlyArray<readonly [PL, PL]> = [
  // Face
  [PoseLandmark.LEFT_EAR, PoseLandmark.LEFT_EYE],
  [PoseLandmark.LEFT_EYE, PoseLandmark.NOSE],
  [PoseLandmark.NOSE, PoseLandmark.RIGHT_EYE],
  [PoseLandmark.RIGHT_EYE, PoseLandmark.RIGHT_EAR],
  // Shoulders / trunk
  [PoseLandmark.LEFT_SHOULDER, PoseLandmark.RIGHT_SHOULDER],
  [PoseLandmark.LEFT_SHOULDER, PoseLandmark.LEFT_HIP],
  [PoseLandmark.RIGHT_SHOULDER, PoseLandmark.RIGHT_HIP],
  [PoseLandmark.LEFT_HIP, PoseLandmark.RIGHT_HIP],
  // Left arm
  [PoseLandmark.LEFT_SHOULDER, PoseLandmark.LEFT_ELBOW],
  [PoseLandmark.LEFT_ELBOW, PoseLandmark.LEFT_WRIST],
  // Right arm
  [PoseLandmark.RIGHT_SHOULDER, PoseLandmark.RIGHT_ELBOW],
  [PoseLandmark.RIGHT_ELBOW, PoseLandmark.RIGHT_WRIST],
  // Left leg
  [PoseLandmark.LEFT_HIP, PoseLandmark.LEFT_KNEE],
  [PoseLandmark.LEFT_KNEE, PoseLandmark.LEFT_ANKLE],
  [PoseLandmark.LEFT_ANKLE, PoseLandmark.LEFT_HEEL],
  [PoseLandmark.LEFT_HEEL, PoseLandmark.LEFT_FOOT_INDEX],
  // Right leg
  [PoseLandmark.RIGHT_HIP, PoseLandmark.RIGHT_KNEE],
  [PoseLandmark.RIGHT_KNEE, PoseLandmark.RIGHT_ANKLE],
  [PoseLandmark.RIGHT_ANKLE, PoseLandmark.RIGHT_HEEL],
  [PoseLandmark.RIGHT_HEEL, PoseLandmark.RIGHT_FOOT_INDEX]
]

/** Joints we render as dots (skip the dense face mesh points for clarity). */
const JOINT_POINTS: readonly PL[] = [
  PoseLandmark.NOSE,
  PoseLandmark.LEFT_EAR,
  PoseLandmark.RIGHT_EAR,
  PoseLandmark.LEFT_SHOULDER,
  PoseLandmark.RIGHT_SHOULDER,
  PoseLandmark.LEFT_ELBOW,
  PoseLandmark.RIGHT_ELBOW,
  PoseLandmark.LEFT_WRIST,
  PoseLandmark.RIGHT_WRIST,
  PoseLandmark.LEFT_HIP,
  PoseLandmark.RIGHT_HIP,
  PoseLandmark.LEFT_KNEE,
  PoseLandmark.RIGHT_KNEE,
  PoseLandmark.LEFT_ANKLE,
  PoseLandmark.RIGHT_ANKLE
]

const MIN_VIS = 0.3

/** The five derived point keys, in draw order. */
const DERIVED_POINTS: readonly (keyof Omit<DerivedSkeleton, 'segments'>)[] = [
  'earMid',
  'shoulderMid',
  'neckBase',
  'midTrunk',
  'hipMid'
]

/** Which landmark index is the active-angle vertex for the current selection. */
function activeVertex(
  selection: OverlayCanvasProps['selection']
): PL | null {
  if (!selection) return null
  const spec = selection.movement.joints[selection.side]
  return spec ? spec.vertex : null
}

function px(lm: Landmark2D, w: number, h: number): [number, number] {
  return [lm.x * w, lm.y * h]
}

export function OverlayCanvas(props: OverlayCanvasProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Largest remainingMs seen in the current countdown — CaptureProgress does
  // not carry the configured total, so we learn it from the first frame(s)
  // to drive the ring's fill fraction. Reset once the phase leaves countdown.
  const countdownTotalRef = useRef(0)

  // Redraw whenever the analysis frame changes.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // Match the backing store to the on-screen size for crisp lines.
    const rect = canvas.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    const w = Math.max(1, Math.round(rect.width))
    const h = Math.max(1, Math.round(rect.height))
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr
      canvas.height = h * dpr
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)

    const analysis = props.analysis

    // The capture HUD must render even during a no-pose frame — the doctor
    // needs the countdown/failure state regardless of detection dropouts.
    const capture = analysis?.capture ?? null
    if (capture) drawCaptureHud(ctx, capture, w, h, countdownTotalRef)
    else countdownTotalRef.current = 0

    if (!analysis || !analysis.pose.present) return
    const screen = analysis.pose.screen
    if (!screen || screen.length < 33) return

    const vis = (i: number): boolean => (screen[i]?.visibility ?? 0) >= MIN_VIS

    // --- Bones ---
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = SKELETON
    ctx.lineWidth = 3
    ctx.globalAlpha = 0.9
    for (const [a, b] of BONES) {
      if (!vis(a) || !vis(b)) continue
      const [ax, ay] = px(screen[a], w, h)
      const [bx, by] = px(screen[b], w, h)
      ctx.beginPath()
      ctx.moveTo(ax, ay)
      ctx.lineTo(bx, by)
      ctx.stroke()
    }

    // --- Joints ---
    ctx.globalAlpha = 1
    ctx.fillStyle = JOINT
    for (const i of JOINT_POINTS) {
      if (!vis(i)) continue
      const [x, y] = px(screen[i], w, h)
      ctx.beginPath()
      ctx.arc(x, y, 4, 0, Math.PI * 2)
      ctx.fill()
    }

    // --- Derived skeleton (neck / spine midline / pelvis center) ---
    // Dashed mint segments + ring points: clearly "computed" next to the
    // solid teal raw bones, yet in the same visual family. Each point /
    // segment drops out independently when its derived value is null.
    const derived = analysis.derived ?? null
    if (derived) drawDerivedSkeleton(ctx, derived, w, h)

    // --- Active joint angle arc + readout ---
    const vtx = activeVertex(props.selection)
    const spec = props.selection?.movement.joints[props.selection.side] ?? null
    const angle = analysis.activeAngleDeg
    const usable = analysis.gate.usable

    if (vtx != null && spec && vis(vtx) && vis(spec.a) && vis(spec.b) && angle != null) {
      const [vx, vy] = px(screen[vtx], w, h)
      const [ax, ay] = px(screen[spec.a], w, h)
      const [bx, by] = px(screen[spec.b], w, h)

      const a0 = Math.atan2(ay - vy, ax - vx)
      const a1 = Math.atan2(by - vy, bx - vx)
      const arcColor = usable ? ARC : GREYED

      // Arc wedge between the two rays at the vertex.
      ctx.globalAlpha = usable ? 0.85 : 0.5
      ctx.strokeStyle = arcColor
      ctx.lineWidth = 2.5
      const r = 26
      ctx.beginPath()
      ctx.arc(vx, vy, r, a0, a1, angularDelta(a0, a1) > Math.PI)
      ctx.stroke()

      // Numeric readout at the vertex.
      drawReadout(ctx, `${Math.round(angle)}°`, vx, vy, usable ? READOUT : GREYED)
      ctx.globalAlpha = 1

      // --- Min / max badges near the vertex ---
      const { minDeg, maxDeg } = analysis.rom
      drawBadge(ctx, `min ${Math.round(minDeg)}°`, vx + 34, vy - 8, MIN_BADGE)
      drawBadge(ctx, `max ${Math.round(maxDeg)}°`, vx + 34, vy + 12, MAX_BADGE)
    }

    ctx.globalAlpha = 1
  }, [props.analysis, props.selection])

  return <canvas ref={canvasRef} className="ss-overlay-canvas" aria-hidden />
}

/** Draw the derived neck/spine/pelvis layer (Part E-overlay). */
function drawDerivedSkeleton(
  ctx: CanvasRenderingContext2D,
  derived: DerivedSkeleton,
  w: number,
  h: number
): void {
  // Segments: dashed mint lines between the derived points named by the
  // engine. A segment renders only when BOTH its endpoints are non-null.
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = DERIVED
  ctx.lineWidth = 2.5
  ctx.globalAlpha = 0.95
  ctx.setLineDash([6, 5])
  for (const [ka, kb] of derived.segments) {
    const a = derived[ka]
    const b = derived[kb]
    if (!a || !b) continue
    const [ax, ay] = px(a, w, h)
    const [bx, by] = px(b, w, h)
    ctx.beginPath()
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
    ctx.stroke()
  }
  ctx.setLineDash([])

  // Points: mint ring markers (vs the raw skeleton's solid dots) so a doctor
  // can tell "computed" from "detected" at a glance.
  for (const key of DERIVED_POINTS) {
    const p = derived[key]
    if (!p) continue
    const [x, y] = px(p, w, h)
    ctx.beginPath()
    ctx.arc(x, y, 4.5, 0, Math.PI * 2)
    ctx.fillStyle = HUD_LINE
    ctx.fill()
    ctx.strokeStyle = DERIVED
    ctx.lineWidth = 2
    ctx.stroke()
  }
  ctx.restore()
}

/** Hold-to-measure HUD: countdown ring / hold-steady fill / done / failed. */
function drawCaptureHud(
  ctx: CanvasRenderingContext2D,
  capture: CaptureProgress,
  w: number,
  h: number,
  countdownTotalRef: { current: number }
): void {
  const cx = w / 2
  const cy = h * 0.3
  const radius = 36

  // Learn the countdown's total from the largest remainingMs observed.
  if (capture.phase === 'countdown') {
    if (capture.remainingMs > countdownTotalRef.current) {
      countdownTotalRef.current = capture.remainingMs
    }
  } else {
    countdownTotalRef.current = 0
  }

  ctx.save()

  const ring = (fraction: number, color: string): void => {
    // Track.
    ctx.beginPath()
    ctx.arc(cx, cy, radius, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(240, 253, 249, 0.25)'
    ctx.lineWidth = 5
    ctx.stroke()
    // Fill from 12 o'clock, clockwise.
    const f = Math.max(0, Math.min(1, fraction))
    if (f > 0) {
      ctx.beginPath()
      ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2)
      ctx.strokeStyle = color
      ctx.lineWidth = 5
      ctx.stroke()
    }
  }

  const disc = (color: string): void => {
    ctx.beginPath()
    ctx.arc(cx, cy, radius - 4, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
  }

  const centerText = (text: string, font: string, color: string): void => {
    ctx.font = font
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = color
    ctx.fillText(text, cx, cy)
  }

  const cueBelow = (text: string, color: string): void => {
    ctx.font = '600 13px Inter, -apple-system, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const tw = ctx.measureText(text).width
    const bx = cx - tw / 2 - 8
    const by = cy + radius + 12
    ctx.fillStyle = HUD_LINE
    roundRect(ctx, bx, by, tw + 16, 22, 6)
    ctx.fill()
    ctx.fillStyle = color
    ctx.fillText(text, cx, by + 11)
  }

  // Dim backing disc so the HUD stays legible over any video.
  disc(HUD_LINE)

  switch (capture.phase) {
    case 'countdown': {
      const total = countdownTotalRef.current || 1
      const elapsedFraction = 1 - capture.remainingMs / total
      ring(elapsedFraction, DERIVED)
      const secs = Math.max(1, Math.ceil(capture.remainingMs / 1000))
      centerText(String(secs), '700 30px Inter, -apple-system, sans-serif', READOUT)
      cueBelow('Get into position…', READOUT)
      break
    }
    case 'sampling': {
      const fraction =
        capture.samplesTarget > 0 ? capture.samplesCollected / capture.samplesTarget : 0
      ring(fraction, CTA)
      centerText(
        `${capture.samplesCollected}/${capture.samplesTarget}`,
        '700 16px ui-monospace, Menlo, monospace',
        READOUT
      )
      cueBelow('Hold steady', READOUT)
      break
    }
    case 'done': {
      ring(1, OK)
      // Check mark.
      ctx.strokeStyle = OK
      ctx.lineWidth = 5
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(cx - 14, cy + 1)
      ctx.lineTo(cx - 4, cy + 11)
      ctx.lineTo(cx + 15, cy - 10)
      ctx.stroke()
      cueBelow('Captured', OK)
      break
    }
    case 'failed': {
      ring(1, DANGER)
      // Cross mark.
      ctx.strokeStyle = DANGER
      ctx.lineWidth = 5
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(cx - 11, cy - 11)
      ctx.lineTo(cx + 11, cy + 11)
      ctx.moveTo(cx + 11, cy - 11)
      ctx.lineTo(cx - 11, cy + 11)
      ctx.stroke()
      cueBelow('Capture failed — try again', DANGER)
      break
    }
    case 'idle':
      break
  }

  ctx.restore()
}

/** Smallest positive angular sweep between two absolute angles. */
function angularDelta(a0: number, a1: number): number {
  let d = a1 - a0
  while (d < 0) d += Math.PI * 2
  while (d > Math.PI * 2) d -= Math.PI * 2
  return d
}

function drawReadout(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string
): void {
  ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, monospace'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  const padX = 5
  const tw = ctx.measureText(text).width
  const bx = x + 8
  const by = y - 10
  ctx.fillStyle = HUD_LINE
  roundRect(ctx, bx - padX, by, tw + padX * 2, 20, 5)
  ctx.fill()
  ctx.fillStyle = color
  ctx.fillText(text, bx, by + 10)
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string
): void {
  ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  const padX = 5
  const tw = ctx.measureText(text).width
  ctx.fillStyle = HUD_LINE
  roundRect(ctx, x - padX, y - 8, tw + padX * 2, 16, 4)
  ctx.fill()
  ctx.fillStyle = color
  ctx.fillText(text, x, y)
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}
