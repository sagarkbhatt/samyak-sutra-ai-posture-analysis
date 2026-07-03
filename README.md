<div align="center">
  <img src="src/renderer/assets/logo.png" width="96" height="96" alt="Samyak Sutra" />
  <h1>Samyak Sutra — AI Posture Analysis</h1>
  <p><em>A macOS tele-assessment tool for live posture &amp; range-of-motion (ROM) analysis during Zoho Meeting consults.</em></p>
</div>

---

## What it is

A **doctor-side macOS desktop app** (Electron) that a physiotherapist runs alongside a live
Zoho Meeting. It screen-captures the meeting window, isolates the patient's video tile, runs
**on-device pose estimation** (MediaPipe), and overlays a live skeleton + joint-angle readouts.
The doctor shares the tool window back into the call so **both doctor and patient** see the
analysis. At session end it produces a structured, editable summary to paste into the record.

It is **human-assisted by design**: the doctor picks the body region + movement, controls
start/stop, and reviews/edits the summary. The tool *measures*; it does not *diagnose*.

> Built to the spec in [PRD-posture-rom-tool.md](PRD-posture-rom-tool.md). This repo implements
> **Phase 1 (core measurement engine)** and **Phase 2 (session + summary)**. Phase 3 (automated
> Zoho push) is out of scope; the export JSON is already Zoho-ready.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the technical design and the decisions behind it.

---

## Key features

- 🎥 **Screen capture** of any window via Electron `desktopCapturer` (no Zoho API dependency).
- ✂️ **Patient-tile crop** — a draggable box isolates the patient; re-crop when the layout shifts.
- 🦴 **On-device pose** — MediaPipe Pose Landmarker (33 landmarks + 3D world coords), bundled locally.
- 📐 **Plane-aware biomechanics** — a patient-local body frame decomposes motion into
  sagittal / frontal / transverse planes (not camera-relative).
- 🎯 **ROM + reps + posture** — live angle, running min/max/excursion, generic rep counting,
  craniovertebral angle (forward head), shoulder level, lateral neck tilt, pelvic tilt.
- 🚦 **Honest confidence** — a live Front/Side/Angled view indicator; readings the current view
  can't support are greyed out with a repositioning nudge, never shown as confident wrong numbers.
- 📋 **Editable summary** — every observation pre-filled and editable, plus a free-text
  assessment; export via **Copy to clipboard** (formatted text) or **Download JSON** (Zoho SOAP model).
- 🔒 **No recording** — frames are processed in memory and discarded; only derived numbers +
  the doctor's notes ever persist. Fully offline except the Zoho call itself.

---

## Requirements

- **macOS** (Apple Silicon or Intel).
- **Node.js ≥ 18** and npm (developed on Node 23 / npm 11).
- A running **Zoho Meeting** for real use (not needed to build/run the app itself).

---

## Getting started

```bash
cd ai-posture-analysis
npm install            # install dependencies

npm run prepare:assets # one-time: download the pose model + copy the MediaPipe WASM
npm run dev            # launch the app in development (hot reload)
```

`npm run prepare:assets` runs two scripts:
- `fetch:model` — downloads `pose_landmarker_full.task` (~9 MB) into `resources/models/`.
- `copy:wasm` — copies the MediaPipe WASM fileset into `src/renderer/public/wasm/` so it
  ships with the app and loads offline. (`npm run dev` also runs `copy:wasm` automatically.)

Both produce **git-ignored, regenerable** assets — they are not committed.

### First run — Screen Recording permission

macOS requires **Screen Recording** permission before any app can read another window. On first
launch the app shows a guided panel:

1. Click **Open Privacy Settings** → System Settings → Privacy &amp; Security → Screen Recording.
2. Enable **Samyak Sutra**.
3. Click **Relaunch**.

---

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Copy WASM, then run the app with hot reload (`electron-vite dev`). |
| `npm run build` | Prepare assets → typecheck → build → package a macOS app (`electron-builder --mac`). |
| `npm run build:unpack` | Build an unpackaged app dir (fast; for local inspection). |
| `npm run typecheck` | `tsc --noEmit` across the whole project. |
| `npm test` | Run the unit test suite (Vitest). |
| `npm run fetch:model` | Download the pose model only. |
| `npm run copy:wasm` | Copy the MediaPipe WASM fileset only. |

---

## Usage flow

1. **Launch** → grant Screen Recording permission (first run only).
2. **Select source** → pick the Zoho Meeting window from the source grid.
3. **Crop** → drag a box around the patient's video tile (re-crop anytime).
4. **Share back** → in Zoho, screen-share *this tool window* so the patient sees the overlay.
5. **Select** Region → Movement → side. The scripted positioning instruction appears and the
   live view indicator confirms the patient is in the right view.
6. **Start Session** → guide the patient; the overlay shows skeleton + live angle + min/max.
   Repeat step 5–6 for more movements (each is logged as a separate observation).
7. **End Session** → review/edit the summary → **Copy** or **Download JSON** → paste into the record.

---

## Configuration (clinical tuning — no code changes)

The supported movements and clinical thresholds are **externalised JSON**, so the clinical side
can tune them without touching code. The app ships with **standard clinical defaults** (AAOS/AMA
ROM norms + common posture cut-offs) so it's usable end-to-end today:

- [`src/shared/config/movements.json`](src/shared/config/movements.json) — **D2**: the movement
  list (region → movement → tracked joints, plane, required view, positioning instruction, target
  ROM, reliability). Covers neck, shoulder, elbow, trunk, hip, knee, ankle + a posture panel.
- [`src/shared/config/thresholds.json`](src/shared/config/thresholds.json) — **D3**: CVA cutoff,
  tilt / shoulder-level cutoffs, min landmark visibility, view tolerance.

📖 **See [CONFIG.md](CONFIG.md)** for the full field reference, the MediaPipe landmark-index table,
and step-by-step instructions for adding movements/regions and tuning thresholds. Editing these
files needs no code changes — just restart (dev) or rebuild.

---

## Privacy (DPDP posture)

- **No frame is ever written to disk or transmitted.** Capture → crop → pose runs entirely in
  memory in a single reused offscreen canvas that is overwritten each frame.
- Only **derived metrics** (angles, ROM, reps) and the **doctor's typed notes** persist, and only
  when the doctor exports them.
- The pose model and WASM runtime are **bundled locally** — no CDN, no network at inference time.

---

## Packaging

```bash
npm run build   # → dist/Samyak Sutra Posture Analysis-<version>.dmg (+ .zip)
```

`electron-builder` bundles the pose model (`extraResources`), the app icon (built from
`build/logo.png`), and the macOS Screen Recording usage description + entitlements. See
[electron-builder.yml](electron-builder.yml).

> Note: builds are **unsigned** by default. For distribution outside your own machine, add an
> Apple Developer ID signing identity and notarization config.

---

## Project layout

```
src/
  shared/     Frozen cross-module contracts: types, config, geometry, pipeline seam
  main/       Electron main: capture, permissions, IPC, model path
  engine/
    pose/     MediaPipe wrapper + body frame + plane decomposition + angles/ROM/CVA/reps
    view/     Facing-angle view detection + reliability gating
  renderer/
    ui/       App shell, source picker, crop box, region/movement selector, controls
    overlay/  Capture→analysis loop + skeleton/angle overlay + live HUD
    session/  Session lifecycle store + editable summary + copy/JSON export
    styles/   Design tokens (Samyak Sutra teal) + globals
```

Full module responsibilities, the per-frame data pipeline, and design decisions are documented in
[ARCHITECTURE.md](ARCHITECTURE.md).

---

## Testing

```bash
npm test
```

48 unit tests cover the pure math and logic against synthetic landmark fixtures: joint angles,
plane decomposition, ROM tracking, rep counting, CVA/posture, view detection, reliability gating,
and summary/JSON export shape.

> The pose engine, capture, and overlay rendering require a live Electron window + camera feed and
> are verified manually per the flow above (they are intentionally not unit-tested).

---

## Status &amp; roadmap

- ✅ Phase 1 — capture, crop, pose, plane decomposition, view gating, ROM/rep/CVA, live overlay.
- ✅ Phase 2 — session lifecycle, multi-observation logging, editable summary, copy/JSON export.
- ⏳ Pending inputs — **D2** (final movement list) and **D3** (target ROMs + thresholds).
- 🔜 Phase 3 — automated Zoho push (Flow / Data Manager) using the existing JSON model.
