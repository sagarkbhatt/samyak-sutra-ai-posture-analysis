# PRD — Samyak Sutra – AI Posture Analysis

**Owner:** Sagar (Samyak Sutra)
**Clinical lead:** Dr. Shreya
**Status:** Draft v2 — scope locked; awaiting D2 (movement list) and D3 (ROM/posture thresholds)
**Last updated:** 3 July 2026

---

## 1. Purpose

A macOS desktop tool that lets the treating physiotherapist run a **posture and range-of-motion (ROM) assessment** during a live **Zoho Meeting** tele-consultation. The tool captures the doctor's screen, analyses the patient's movement in real time, overlays skeleton and joint-angle data, and shares that overlaid view back into the call so **both doctor and patient see it**. At session end it produces a structured summary the doctor copies into the patient's record.

The tool is **human-assisted by design**: the doctor selects the body region and movement, controls start/stop, and reviews/edits the summary. This removes the hardest AI problems (automatic exercise recognition, unsupervised error detection) and keeps the tool reliable and shippable.

---

## 2. Locked Scope

- **Platform:** Zoho Meeting only (WhatsApp and other platforms dropped for v1).
- **OS:** macOS only (Electron desktop app).
- **Patient visibility:** Yes — via Zoho Meeting screen-share of the tool window.
- **Name:** Samyak Sutra – AI Posture Analysis.
- **Human-assisted:** doctor selects region + movement, starts/ends session, edits summary.
- **Summary handoff (v1):** manual copy-paste; automated Zoho push is a later phase.

---

## 3. Goals and Non-Goals

### Goals
- Measure joint **range of motion** (min/max angle, excursion) for a defined movement list.
- Assess **static posture** (forward head, shoulder/pelvic level, lateral tilt) from a held position.
- Show the overlaid analysis to **both doctor and patient** live.
- Generate a **clean, editable, copy-paste summary** at session end, structured for later Zoho import.
- Achieve **≥80% usable-session rate** for view-matched movements under adequate conditions (see §4).

### Non-Goals (v1)
- Automatic recognition/classification of which exercise is performed (doctor selects it).
- Automatic detection of compensatory movement / "bad form" (doctor flags it manually).
- Any video recording or cloud upload of the patient feed.
- Direct Zoho integration (summary is manual copy-paste in v1).
- Precision goniometry / medico-legal measurement. Output is a clinical *aid*, not a certified instrument.
- Windows/Linux support; multi-patient / multi-person in frame.

---

## 4. Success Metric — defining "80%"

> For movements in the **Supported Movement List (§10, pending D2)**, performed in the **correct camera view** with the relevant body segments visible and reasonably lit, the tool produces **clinically usable ROM/posture readings in at least 80% of sessions**, as judged by Dr. Shreya against her own visual estimate.

This does **not** claim to detect 80% of all possible human movements, and does not guarantee accuracy when the patient is in the wrong view, poorly lit, partially out of frame, or on a degraded connection. The reliability ceiling is set by **input video quality**, not the algorithm — which is why the **positioning protocol (§9.3)** and **view-based reliability gating (§8.6)** are core requirements.

---

## 5. Users and Context

- **Primary user:** Dr. Shreya, operating the tool on her own Mac during Zoho Meeting consults.
- **Subject:** the patient, joining via Zoho Meeting on a phone or laptop camera in an uncontrolled home environment.
- **Environment assumptions:** consumer cameras, variable lighting/bandwidth, single camera, patient can follow simple positioning instructions.

---

## 6. Key Design Principles

1. **Human-in-the-loop.** The doctor drives every decision. The tool measures; it does not diagnose.
2. **No recording.** Frames are processed in memory and discarded immediately. Only derived numbers and the doctor's typed notes persist. Hard rule — underpins the DPDP posture.
3. **Patient-visible via screen share.** The overlay renders in the tool window, which the doctor shares into Zoho Meeting so the patient sees it too.
4. **No platform API dependency.** Because it works by screen capture, the tool does not depend on any Zoho Meeting API — it just reads pixels and renders.
5. **Honest confidence.** When a reading is unreliable for the current view, the tool greys it out rather than showing a confident wrong number.
6. **Zoho-ready from day one.** The summary data model mirrors the Consultation module's SOAP structure so the later automated push needs no rework.

---

## 7. Core Concept — How It Works

1. Doctor opens the app (Electron, Mac) alongside the running Zoho Meeting window.
2. macOS Screen Recording permission granted once (§12).
3. Doctor pins/spotlights the patient in Zoho so their tile stays in a stable position.
4. Doctor drags a box around the **patient's video tile** (one-time crop; re-crop button available).
5. Cropped stream → **MediaPipe Pose Landmarker** → 2D pixel + 3D world landmarks.
6. Tool builds a **body-local coordinate frame** and decomposes movement into anatomical planes (§8.5).
7. Skeleton + live angle readouts render over the patient video in the tool window.
8. Doctor shares the **tool window** into Zoho Meeting → patient sees the overlay.
9. Doctor selects region + movement, presses **Start Session**, guides the patient, presses **End Session**.
10. Tool generates an editable **summary**; doctor reviews and copies it into the record.

---

## 8. Functional Requirements

### 8.1 Session lifecycle
- **Start Session** begins measurement, timestamps start, resets counters.
- **End Session** stops measurement, freezes data, opens the summary screen.
- Multiple movements per session, each logged as a separate "observation."
- Pause/resume within a session (nice-to-have, not MVP-critical).

### 8.2 Screen / source capture
- Electron `desktopCapturer` lists windows; doctor picks the Zoho Meeting window.
- Handle the source disappearing (window closed/minimised) with a clear prompt.

### 8.3 Patient tile selection (crop)
- One-time draggable rectangle to isolate the patient's video region.
- Persist for the session; **re-crop button** for when the Zoho layout shifts (e.g. on share start).

### 8.4 Region and movement selection (doctor)
- Two-step selector: **Region** → **Movement** (list from D2).
- Selecting a movement auto-sets: joint(s) to track, required plane, and required camera view, and shows the positioning instruction to relay (§9.3).
- Left / right / bilateral selector where relevant.

### 8.5 Pose engine and plane decomposition
- MediaPipe Pose Landmarker per cropped frame; use **3D world landmarks** for angle math.
- Body-local coordinate frame per frame: up = mid-hip→mid-shoulder; mediolateral = right-hip→left-hip; AP = cross product.
- Decompose each joint's motion into **sagittal / frontal / transverse** components relative to the patient's own axes (plane-aware, not camera-aware).
- **Terminology used consistently in UI and output:**
  - Side view → **sagittal plane** (flexion/extension) → about the **frontal/mediolateral axis**
  - Front view → **frontal (coronal) plane** (abduction/adduction, lateral flexion) → about the **sagittal/AP axis**
  - Rotation → **transverse plane** → about the **vertical axis**
- Confidence-weight any measurement leaning on depth (z); monocular depth is the noisiest signal.

### 8.6 View detection and reliability gating
- Estimate the patient's **facing angle** from shoulder-line/hip-line separation and per-landmark visibility.
- Live **Front / Side / Angled indicator**.
- If required view ≠ current view, **grey out the affected reading** and nudge ("Ask patient to turn side-on").

### 8.7 Measurements
- **ROM:** live current angle; running **min/max**; excursion (max − min) per movement.
- **Rep counting (generic):** peak/valley detection on the active joint angle — one flex-then-return = one rep.
- **Posture (static, from a held position):**
  - **Forward head:** craniovertebral angle (CVA) from side view (shoulder-horizontal vs shoulder→ear line).
  - **Lateral neck tilt:** ear-to-ear line vs horizontal, front view.
  - **Shoulder level:** left vs right shoulder height, front view.
  - **Pelvic tilt (rough):** hip-line orientation, low-confidence label.
- All thresholds/norms from a **config file** (values from D3), so Dr. Shreya can tune them.

### 8.8 Live visualisation
- Overlay skeleton + active joint angle + min/max on the patient video.
- Show selected region/movement, view indicator, rep count, session timer.
- Clean, high-contrast, glanceable during a live consult; readable to the patient once shared.

### 8.9 Summary generation
- On End Session, produce a summary of every observation + a free-text notes field.
- Number fields pre-filled; notes/assessment typed by the doctor; all editable before saving.
- Export: **Copy to clipboard** (formatted text) and **Download JSON**.

---

## 9. The Measurement Model

### 9.1 Why planes matter
A single 2D camera cleanly measures only movement in the plane parallel to the lens. 3D world landmarks + a body frame recover most cross-plane information, but depth-dominant movement from the wrong view stays unreliable. The tool measures what the current view supports and is honest about the rest.

### 9.2 Coverage matrix (illustrative — finalise with D2/D3)

| Region | Movement | Plane | Required view | Reliability |
|---|---|---|---|---|
| Neck | Flexion / Extension | Sagittal | Side | High |
| Neck | Lateral flexion | Frontal | Front | High |
| Neck | Rotation | Transverse | Front | Medium |
| Neck | Forward head (CVA, static) | Sagittal | Side | High |
| Shoulder | Flexion | Sagittal | Side | High |
| Shoulder | Abduction | Frontal | Front | High |
| Shoulder | Extension | Sagittal | Side | Medium |
| Elbow | Flexion / Extension | Sagittal | Side/Front | High |
| Trunk | Flexion | Sagittal | Side | Medium |
| Trunk | Lateral flexion | Frontal | Front | High |
| Hip | Flexion | Sagittal | Side | Medium |
| Hip | Abduction | Frontal | Front | Medium |
| Knee | Flexion / Extension | Sagittal | Side | High |
| Posture | Shoulder level / tilt | Frontal | Front | High |
| Posture | Pelvic tilt | Sagittal | Side | Low |

### 9.3 Positioning protocol
Each movement carries a scripted instruction the doctor relays (e.g. *"Please stand side-on to the camera, full body in frame."*). Controlling the view is how tele-assessment reaches acceptable accuracy — surfaced automatically when a movement is selected.

---

## 10. Supported Movement List (v1) — PENDING D2

To be provided by the clinical side. Placeholder priorities based on caseload (back, knee, neck & shoulder): neck (flex/ext, lateral flexion, rotation, CVA), shoulder (flexion, abduction, extension), elbow (flex/ext), trunk (flexion, lateral flexion), hip (flexion, abduction), knee (flex/ext), posture panel (forward head, shoulder level, lateral tilt, rough pelvic tilt). Final list + per-movement **target ROMs** come from D2/D3.

---

## 11. Summary Output

### 11.1 Copy-paste text (illustrative)
```
Session: 2026-07-03  |  Duration: 14 min
Patient: [ref]

Observations
- Right knee — Flexion (sagittal/side): 8 reps, ROM 40 to 95 deg (excursion 55). Target 0 to 110.
- Left shoulder — Abduction (frontal/front): ROM 0 to 130 deg (excursion 130). Target 0 to 170.
- Posture — Forward head (CVA, side): 46 deg (below threshold = forward head posture noted).

Doctor's notes / assessment
[free text typed by doctor]
```

### 11.2 JSON (Zoho-ready data model)
```json
{
  "session_date": "2026-07-03",
  "patient_ref": "",
  "duration_min": 14,
  "observations": [
    {
      "region": "knee",
      "side": "right",
      "movement": "flexion",
      "plane": "sagittal",
      "view_used": "side",
      "reps": 8,
      "rom_min": 40,
      "rom_max": 95,
      "excursion": 55,
      "target_rom": [0, 110],
      "reliability": "high",
      "quality_flags": []
    }
  ],
  "doctor_notes": ""
}
```

### 11.3 SOAP mapping (for later Zoho push)
- Objective (O): observation numbers (reps, ROM, CVA).
- Assessment (A): doctor_notes.
- No rework needed when manual copy-paste becomes a Zoho Flow / Data Manager push.

---

## 12. Non-Functional Requirements

- **Platform:** macOS only, Electron desktop app, doctor-side.
- **macOS Screen Recording permission:** required for capture. App must prompt/guide the doctor to grant it in System Settings → Privacy & Security → Screen Recording, and restart after granting.
- **Performance:** target ≥15 effective FPS on a mid-range Mac; degrade gracefully.
- **Privacy / DPDP:** no frame written to disk or network; only derived metrics + notes persist locally. Include a one-line patient disclosure that a movement-analysis aid is in use.
- **Offline:** fully functional except for the Zoho call itself; models bundled locally.
- **Resilience:** handle lost capture source, patient out of frame, low light, and Zoho layout shifts without crashing.

---

## 13. Technical Architecture

- **Shell:** Electron (macOS).
- **Capture:** `desktopCapturer` → stream → hidden `<video>` → `<canvas>` per frame.
- **Pose:** MediaPipe Pose Landmarker (Tasks, JS/WASM) — **Apache 2.0, commercial-safe**, on-device, 33 landmarks + 3D world landmarks. (Avoid Ultralytics YOLO-pose: AGPL-3.0 unless licensed.)
- **Math layer:** body-frame construction + plane decomposition + angle/ROM/rep/CVA (custom geometry).
- **UI:** overlay renderer + control panel (region/movement, start/end, live readouts) + summary screen.
- **Config:** external JSON for target ROMs and posture thresholds (from D3) and the movement→plane→view map (from D2).
- **Share-back:** doctor shares the tool window via Zoho Meeting's screen-share. Share the **tool window specifically** (not the whole display) to keep it clean and avoid feedback with the Zoho window.

---

## 14. UX Flow

1. Launch app → grant Screen Recording permission (first run) → select Zoho window as source.
2. Pin patient in Zoho → drag crop box around patient tile.
3. Start Zoho screen-share of the tool window (patient now sees overlay).
4. Select Region → Movement → side; positioning instruction appears; confirm view indicator matches.
5. **Start Session** → guide patient → live overlay + readouts. Repeat 4–5 for more movements.
6. **End Session** → summary screen → edit notes → Copy / Download → paste into record.

---

## 15. Out of Scope / Future Phases

- Automated Zoho push (Flow / Data Manager) replacing copy-paste.
- Automatic exercise **classification** (small CNN/LSTM on keypoint sequences; ~30–50 clean reps per exercise + fine-tuning; physio studies reach 95%+).
- Automatic compensation / "bad form" detection.
- Windows support; WhatsApp / other platforms.
- Cross-session ROM trend charts per patient.

---

## 16. Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Zoho compression / bandwidth degrades landmarks | Lower accuracy | Phase 0 validation on a real Zoho call; reliability gating; positioning protocol |
| Wrong-view measurement | Confident wrong numbers | View detection + grey-out; scripted instructions |
| macOS Screen Recording permission not granted | Capture fails silently | First-run permission flow + clear guidance + restart prompt |
| Zoho layout shifts on share start | Crop misaligns | Pin patient; re-crop button; crop after share starts |
| Monocular depth noise | Unstable cross-plane readings | Confidence-weight depth-dependent values; low-reliability labels |
| Round-trip latency (share-back) | Patient sees slight delay | Acceptable for posture/ROM; document expectation |
| Scope creep into diagnosis claims | Compliance exposure | Frame as movement-tracking aid; doctor owns interpretation |

---

## 17. Open / Pending Inputs

- **D2 — Movement list:** to be provided (sets the selector, planes, required views).
- **D3 — ROM & posture thresholds:** to be provided (target ROMs per movement; CVA and tilt cut-offs).
- Resolved: platform (Zoho Meeting only), OS (macOS), patient visibility (screen-share), name.

---

## 18. Phased Delivery

- **Phase 0 — Validation spike (1–2 days):** screen-capture the Zoho window → MediaPipe → skeleton, on a real Zoho Meeting. Measures true landmark stability + FPS before product build.
- **Phase 1 — Core measurement engine:** capture + crop + pose + plane decomposition + view gating + ROM/rep/CVA + live overlay.
- **Phase 2 — Session + summary:** start/end lifecycle, multi-observation logging, editable summary, copy/JSON export.
- **Phase 3 — Zoho integration (later):** automated push using the existing JSON model.
