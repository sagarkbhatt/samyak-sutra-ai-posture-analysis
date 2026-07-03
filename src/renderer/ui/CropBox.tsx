/* CropBox — draggable/resizable rectangle over the captured video.
   Produces a CropRect in VIDEO-PIXEL coordinates (§8.3). The rect is
   held in display-pixel space while dragging and mapped back to native
   video pixels on confirm. A "Re-crop" affordance lets the doctor redo
   it (share start can shift the layout). */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CropRect } from '@shared/types'
import './CropBox.css'

type Corner = 'nw' | 'ne' | 'sw' | 'se'
type DragMode = { kind: 'move' } | { kind: 'resize'; corner: Corner } | null

interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface CropBoxProps {
  /** The live capture stream to display and crop. */
  stream: MediaStream
  /** Existing crop (in video px) to restore when re-cropping. */
  initialCrop?: CropRect | null
  onConfirm: (crop: CropRect, video: HTMLVideoElement) => void
  onCancel?: () => void
}

const MIN = 40 // minimum box size in display px

export function CropBox({ stream, initialCrop, onConfirm, onCancel }: CropBoxProps): JSX.Element {
  const videoRef = useRef<HTMLVideoElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const [box, setBox] = useState<Box | null>(null)
  const drag = useRef<{ mode: DragMode; startX: number; startY: number; orig: Box } | null>(null)

  /* Attach the stream and size the default box once metadata is known. */
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.srcObject = stream
    v.muted = true
    const onMeta = (): void => {
      void v.play().catch(() => undefined)
      setReady(true)
    }
    v.addEventListener('loadedmetadata', onMeta)
    return () => v.removeEventListener('loadedmetadata', onMeta)
  }, [stream])

  /* Scale factor: native video pixels per display pixel. */
  const scale = useCallback((): { sx: number; sy: number } => {
    const v = videoRef.current
    if (!v || !v.videoWidth) return { sx: 1, sy: 1 }
    return { sx: v.videoWidth / v.clientWidth, sy: v.videoHeight / v.clientHeight }
  }, [])

  /* Initialise the display box after the video lays out. */
  useEffect(() => {
    if (!ready) return
    const v = videoRef.current
    if (!v) return
    if (initialCrop && v.videoWidth) {
      const { sx, sy } = scale()
      setBox({
        x: initialCrop.x / sx,
        y: initialCrop.y / sy,
        w: initialCrop.width / sx,
        h: initialCrop.height / sy
      })
    } else {
      // Default: centred 60% box.
      const w = v.clientWidth * 0.6
      const h = v.clientHeight * 0.8
      setBox({ x: (v.clientWidth - w) / 2, y: (v.clientHeight - h) / 2, w, h })
    }
  }, [ready, initialCrop, scale])

  const clampBox = useCallback((b: Box): Box => {
    const v = videoRef.current
    const maxW = v?.clientWidth ?? b.w
    const maxH = v?.clientHeight ?? b.h
    const w = Math.max(MIN, Math.min(b.w, maxW))
    const h = Math.max(MIN, Math.min(b.h, maxH))
    const x = Math.max(0, Math.min(b.x, maxW - w))
    const y = Math.max(0, Math.min(b.y, maxH - h))
    return { x, y, w, h }
  }, [])

  const onPointerDown = useCallback(
    (mode: DragMode) => (e: React.PointerEvent) => {
      if (!box) return
      e.preventDefault()
      e.stopPropagation()
      ;(e.target as Element).setPointerCapture?.(e.pointerId)
      drag.current = { mode, startX: e.clientX, startY: e.clientY, orig: { ...box } }
    },
    [box]
  )

  useEffect(() => {
    const onMove = (e: PointerEvent): void => {
      const d = drag.current
      if (!d || !d.mode) return
      const dx = e.clientX - d.startX
      const dy = e.clientY - d.startY
      const o = d.orig
      if (d.mode.kind === 'move') {
        setBox(clampBox({ ...o, x: o.x + dx, y: o.y + dy }))
        return
      }
      let { x, y, w, h } = o
      const c = d.mode.corner
      if (c === 'nw') { x = o.x + dx; y = o.y + dy; w = o.w - dx; h = o.h - dy }
      if (c === 'ne') { y = o.y + dy; w = o.w + dx; h = o.h - dy }
      if (c === 'sw') { x = o.x + dx; w = o.w - dx; h = o.h + dy }
      if (c === 'se') { w = o.w + dx; h = o.h + dy }
      // Prevent inversion.
      if (w < MIN) { if (c === 'nw' || c === 'sw') x = o.x + o.w - MIN; w = MIN }
      if (h < MIN) { if (c === 'nw' || c === 'ne') y = o.y + o.h - MIN; h = MIN }
      setBox(clampBox({ x, y, w, h }))
    }
    const onUp = (): void => {
      drag.current = null
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [clampBox])

  const confirm = useCallback(() => {
    const v = videoRef.current
    if (!v || !box) return
    const { sx, sy } = scale()
    const crop: CropRect = {
      x: Math.round(box.x * sx),
      y: Math.round(box.y * sy),
      width: Math.round(box.w * sx),
      height: Math.round(box.h * sy)
    }
    onConfirm(crop, v)
  }, [box, scale, onConfirm])

  return (
    <div className="cropper" ref={wrapRef}>
      <video className="cropper-video" ref={videoRef} playsInline />
      <div className="cropper-hint">Drag to frame just the patient. This crop is analysed.</div>

      {box && (
        <div
          className="crop-rect"
          style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
          onPointerDown={onPointerDown({ kind: 'move' })}
          role="group"
          aria-label="Crop selection"
        >
          {(['nw', 'ne', 'sw', 'se'] as Corner[]).map((c) => (
            <span
              key={c}
              className={`crop-handle ${c}`}
              onPointerDown={onPointerDown({ kind: 'resize', corner: c })}
            />
          ))}
        </div>
      )}

      <div className="cropper-toolbar">
        {onCancel && (
          <button className="btn btn-ghost" onClick={onCancel}>
            Change source
          </button>
        )}
        <button className="btn btn-primary" onClick={confirm} disabled={!box}>
          Use this crop
        </button>
      </div>
    </div>
  )
}
