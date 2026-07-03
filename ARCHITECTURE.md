# Architecture &amp; Design Decisions

**Samyak Sutra — AI Posture Analysis** · macOS Electron tele-assessment tool.
Companion to the [README](README.md) and the [PRD](PRD-posture-rom-tool.md). This document explains
*how* the app is built and *why* it is built that way.

---

## 1. System overview

A single Electron app with the standard three processes:

```
┌───────────────────────────────────────────────────────────────────────────┐
│  MAIN process (Node)                                                        │
│  • window lifecycle + single-instance lock                                 │
│  • desktopCapturer → source list          • Screen Recording permission    │
│  • serves the bundled model path (file://) • NEVER touches pixels          │
└───────────────▲───────────────────────────────────────────────────────────┘
                │ contextBridge `window.api` (typed IPC)
┌───────────────┴───────────────────────────────────────────────────────────┐
│  RENDERER process (Chromium + React)                                       │
│                                                                            │
│   getUserMedia(desktop)  →  <video>  ─┐                                    │
│                                       ▼                                    │
│   ui/  ── selection ─────────►  overlay/captureLoop  ──────────►  overlay  │
│   (region, movement, crop)      per-frame pipeline               canvas+HUD │
│                                       │                                    │
│                                       ▼                                    │
│                              session/ store  ──►  summary + export (JSON)  │
└────────────────────────────────────────────────────────────────────────────┘
```

**Pixels live only in the renderer.** The main process lists windows, reports permission, and
hands over the local model path — it never reads frame data. This keeps the privacy guarantee
(§6 of the PRD) structurally enforced, not just by convention.

---

## 2. The per-frame pipeline (the integration seam)

Everything real happens in `overlay/captureLoop.ts`, once per animation frame (throttled to
≥15 FPS, frames skipped under load):

```
getFrame(video, crop)                        // draw cropped region to offscreen canvas
  → PoseEngine.estimate()          → PoseResult      { world[], screen[], present }
  → buildBodyFrame()               → BodyFrame       { up, mediolateral, ap, origin }
  → primaryAngle() / RomTracker    → activeAngle, RomState { min,max,excursion,reps }
  → estimateView()                 → ViewEstimate    { view, facingDeg, confidence }
  → gateReliability()              → ReliabilityGate { usable, reliability, nudge }
  = FrameAnalysis  ───────────────►  OverlayCanvas + LiveReadouts + sessionStore
```

This chain of signatures is defined **once** in [`src/shared/pipeline.ts`](src/shared/pipeline.ts)
and frozen. Every module implements or consumes those exact types, so the parts compose without
knowing each other's internals. `FrameAnalysis` is the single object the overlay renders and the
session logs.

---

## 3. Module boundaries

| Module | Responsibility | Key files |
|---|---|---|
| `shared/` | Frozen contracts + pure helpers + config. The dependency floor everything imports. | `types.ts`, `pipeline.ts`, `ui-contracts.ts`, `geometry.ts`, `config/` |
| `main/` | Capture source enumeration, macOS permission flow, IPC, model path. Pixel-free. | `index.ts`, `capture.ts`, `permissions.ts`, `ipc.ts`, `preload.ts` |
| `engine/pose/` | MediaPipe wrapper + biomechanics: body frame, plane decomposition, angles, ROM, reps, CVA/posture. Pure math except the MediaPipe wrapper. | `poseEngine.ts`, `bodyFrame.ts`, `planeDecomp.ts`, `angles.ts`, `reps.ts` |
| `engine/view/` | Facing-angle estimation + reliability gating (grey-out + nudges). Pure. | `viewDetect.ts`, `reliability.ts` |
| `renderer/ui/` | App shell, state machine, source picker, crop box, region/movement selector, session controls. | `App.tsx`, `Shell.tsx`, `SourcePicker.tsx`, `CropBox.tsx`, `RegionMovementSelector.tsx`, `SessionControls.tsx` |
| `renderer/overlay/` | The capture→analysis loop + skeleton/angle overlay + live HUD. | `captureLoop.ts`, `OverlayCanvas.tsx`, `readouts.tsx` |
| `renderer/session/` | Session lifecycle store + editable summary + copy-text / JSON export. | `sessionStore.ts`, `SummaryScreen.tsx`, `exporters.ts` |

The app's cross-cutting wiring (running the loop, resetting ROM, logging observations on
movement-switch and session-end) lives in `ui/App.tsx` — the one place that legitimately knows
about all the pieces.

---

## 4. The measurement model (why planes, not pixels)

A single 2D camera cleanly measures only motion *parallel to the lens*. To be honest about the
rest, the engine:

1. Uses MediaPipe **3D world landmarks** (metric, origin ≈ mid-hip), not just 2D pixels.
2. Builds a **patient-local coordinate frame** each frame (PRD §8.5):
   `up = mid-hip→mid-shoulder`, `mediolateral = right-hip→left-hip`, `ap = up × mediolateral`.
3. Expresses the moving segment in *that* frame and decomposes it into **sagittal / frontal /
   transverse** components — plane-aware, not camera-aware. So "shoulder flexion" reads the same
   whether the patient is slightly rotated or not.
4. **Gates on view.** `viewDetect` estimates the facing angle from shoulder/hip-line projection
   plus left/right visibility asymmetry; `reliability` compares that to the movement's required
   view and, on mismatch, marks the reading unusable (greyed) with a repositioning nudge.
   Depth-dominant (transverse) readings are down-weighted because monocular depth is noisy.

This is the core reason the tool can claim usable readings without pretending a webcam is a
goniometer.

---

## 5. Design decisions &amp; trade-offs

**Electron + electron-vite + React 18 + TypeScript.**
Electron is mandated (desktop capture + window share-back). electron-vite gives fast HMR and a
clean main/preload/renderer split. React was chosen over vanilla because the app is genuinely
stateful (a permission→source→crop→session→summary machine, multi-observation logging, live
frame state) and because component boundaries let the build be parallelised cleanly. Styling stays
plain CSS with design tokens (no CSS-in-JS), matching the Samyak Sutra v3 theme.

**MediaPipe Pose Landmarker (Tasks, WASM) — not YOLO-pose.**
Apache-2.0 and commercial-safe, on-device, 33 landmarks *with 3D world coordinates* (needed for
the body-frame math). Ultralytics YOLO-pose is AGPL-3.0 and was explicitly avoided (PRD §13).

**Everything offline, bundled locally.**
The `.task` model (`fetch:model`) and the WASM fileset (`copy:wasm`) are bundled, not fetched from
a CDN, to satisfy the offline requirement (§12). The WASM is copied into the renderer's
`public/wasm/` so it ships beside `index.html` and resolves via `document.baseURI` in both dev and
packaged builds — avoiding a `node_modules` runtime dependency that would break once packaged.
The CSP allows `wasm-unsafe-eval` (required to instantiate WebAssembly) and `blob:` workers, and
nothing else external.

**Privacy enforced by structure.**
Frames never leave the renderer, are drawn into one reused offscreen canvas, and are never read
back to a blob/dataURL or written anywhere. The main process is pixel-free. This makes "no
recording" an architectural property, not a promise.

**Config-driven clinical model.**
The movement→plane→view map (D2) and thresholds (D3) are external JSON validated at load. Tuning
clinical behaviour is a data edit, not a code change — the app ships today with PRD §9.2/§9.3
placeholders and swaps to real values with no logic changes.

**Zoho-ready export from day one.**
`Observation` in `shared/types.ts` mirrors the PRD §11.2 JSON exactly (snake_case field names).
The exporter maps cleanly to SOAP (objective = numbers, assessment = notes), so the future Phase-3
automated push needs no data-model rework — only a transport.

**Honest confidence over silent accuracy.**
When a view can't support a reading, the UI greys it and nudges rather than showing a confident
wrong number. This is a product decision baked into the reliability gate, not an afterthought.

---

## 6. How this codebase was built (parallel agents)

The app was constructed in two stages to allow safe parallelism:

1. **Foundation (single-threaded):** the entire `shared/` contract layer (types, the
   `pipeline.ts` seam, `ui-contracts.ts` component props, geometry, config), the scaffold, the
   design tokens, and compiling stubs for every module. Freezing the contracts *first* is what
   made the fan-out safe.
2. **Fan-out (six parallel agents):** one agent per module folder (`main`, `engine/pose`,
   `engine/view`, `renderer/ui`, `renderer/overlay`, `renderer/session`), each coding only against
   the frozen `shared/` contracts and owning a **disjoint directory** — the isolation mechanism,
   since this project is not a git repo and worktrees weren't available. UI mounts for the
   in-flight overlay/session modules were stubbed behind typed placeholders and swapped at
   integration.
3. **Integration (single-threaded):** placeholder swap, capture-loop + observation-logging wiring
   (the one seam no single agent owned), full typecheck, tests, and offline-packaging fixes.

The frozen-contracts-first approach meant integration was a wire-up, not a rewrite.

---

## 7. Known limitations

- **Movement re-selection restarts the capture loop** (re-initialises the pose engine, a few
  hundred ms). Acceptable because the doctor switches movements occasionally, not per-frame.
- **Reliability ceiling is input quality**, not the algorithm — Zoho compression, lighting, and
  bandwidth set the accuracy floor. The positioning protocol and view gating exist to manage this.
- **Not a certified instrument.** Output is a clinical aid; the doctor owns interpretation.
- **Unsigned builds** by default — add Developer ID signing + notarization for distribution.
- **macOS only.** Windows/Linux, multi-person frames, and automatic exercise classification are
  explicit non-goals for v1.

---

## 8. Where to change things

| I want to… | Edit |
|---|---|
| Add/adjust movements, joints, required views, target ROMs | `src/shared/config/movements.json` |
| Tune CVA / tilt / visibility / view thresholds | `src/shared/config/thresholds.json` |
| Change a cross-module type / the pipeline seam | `src/shared/{types,pipeline,ui-contracts}.ts` (ripples everywhere — do deliberately) |
| Adjust the biomechanics math | `src/engine/pose/*` |
| Adjust view detection / gating behaviour | `src/engine/view/*` |
| Change the overlay look or HUD | `src/renderer/overlay/*` |
| Change the summary text / JSON format | `src/renderer/session/exporters.ts` |
| Change branding / theme | `src/renderer/styles/tokens.css` |
