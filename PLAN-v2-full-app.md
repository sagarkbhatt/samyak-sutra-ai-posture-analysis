# Samyak Sutra — AI Posture Analysis · V2 Full-Featured Build Plan

Status: **planning / awaiting go-ahead**. This is the execution blueprint for
turning the working V1 measurement tool into a full-featured, high-accuracy
clinical assessment app.

## Locked decisions
- **Model:** Pose Landmarker **Full** only (no heavy — keep ≥15fps).
- **Scale:** **Automatic** (no patient height input). Derived from anthropometric
  segment ratios + MediaPipe metric world landmarks. Angles are scale-invariant;
  scale only affects distance/posture metrics.
- **Analysis:** extensive (Part D — full catalogue + derived analytics).
- **Multiple observations:** explicit capture + reviewable list + protocols.
- **Persistence:** local **SQLite** (better-sqlite3 in main process, rebuilt for
  Electron), stored under `app.getPath('userData')`. Enables patient history and
  cross-session trends. Raw frames are never written; only structured
  measurements + optional user-exported annotated snapshots.

---

## Movement Catalogue (available for analysis)

Reliability is honest about monocular single-camera limits. **Coarse/Low** items
grey out unless the view is good (the reliability gate). "Have" = working in V1,
"New" = added in V2.

### Cervical / Neck (4)
| Movement | Plane | View | Reliability | Status |
|---|---|---|---|---|
| Flexion / Extension | sagittal | side | High | Have |
| Lateral flexion | frontal | front | High | Have |
| Rotation | transverse | front | Low | Have |
| Forward-head (CVA) | sagittal | side | High | Have |

### Shoulder (6)
| Movement | Plane | View | Reliability | Status |
|---|---|---|---|---|
| Flexion | sagittal | side | High | Have |
| Extension | sagittal | side | Med | Have |
| Abduction | frontal | front | High | Have |
| Adduction | frontal | front | Med | New |
| Horizontal abduction/adduction | transverse | front | Low | New |
| Internal / external rotation (elbow @90°) | transverse | front | Coarse | New |

### Elbow (1)
| Movement | Plane | View | Reliability | Status |
|---|---|---|---|---|
| Flexion / Extension | sagittal | side | High | Have |

### Wrist (2)
| Movement | Plane | View | Reliability | Status |
|---|---|---|---|---|
| Flexion / Extension | sagittal | side | Coarse | New |
| Radial / ulnar deviation | frontal | front | Coarse | New |

### Trunk / Spine (4)
| Movement | Plane | View | Reliability | Status |
|---|---|---|---|---|
| Flexion | sagittal | side | Med | Have |
| Extension | sagittal | side | Med | Have |
| Lateral flexion | frontal | front | High | Have |
| Rotation | transverse | front | Low | New |

### Hip (5)
| Movement | Plane | View | Reliability | Status |
|---|---|---|---|---|
| Flexion | sagittal | side | Med | Have |
| Extension | sagittal | side | Med | New |
| Abduction | frontal | front | Med | Have |
| Adduction | frontal | front | Med | New |
| Internal / external rotation (seated) | transverse | front | Low | New |

### Knee (1)
| Movement | Plane | View | Reliability | Status |
|---|---|---|---|---|
| Flexion / Extension | sagittal | side | High | Have |

### Ankle (2)
| Movement | Plane | View | Reliability | Status |
|---|---|---|---|---|
| Dorsi / plantarflexion | sagittal | side | Med | Have |
| Inversion / eversion | frontal | front | Coarse | New |

### Static Posture Scans (multi-metric)
| Scan | View | Metrics | Status |
|---|---|---|---|
| Sagittal posture profile | side | Forward-head, rounded-shoulder (protraction), thoracic kyphosis proxy, lumbar lordosis proxy | New |
| Frontal posture | front | Shoulder level, pelvic obliquity, lateral head tilt, scoliosis / lateral-spine screen | Partly have |

### Functional Movement Tests (dynamic, whole-body)
| Test | View | Output | Status |
|---|---|---|---|
| Squat depth & symmetry | side/angled | Knee+hip angle at bottom, L/R symmetry | New |
| Sit-to-stand | side | Rep count + quality | New |
| Single-leg stance / balance | front | Hold time + postural sway | New |
| Trendelenburg | front | Pelvic drop on stance leg | New |
| Overhead squat screen | front/side | Compensation flags | New |

**Total: ~25 goniometric movements + 2 posture scans (8 metrics) + 5 functional tests.**

### Derived analytics on every observation
- ROM vs normative (% of AAOS/AMA norm + deficit, age/sex-adjusted)
- Bilateral asymmetry index (L vs R %)
- Compensation flags (e.g. trunk lean during shoulder abduction)
- Movement quality (smoothness/jerk + rep-to-rep consistency)
- Cross-session trend (from SQLite history)

### Known gaps (not measurable with single-camera pose landmarks)
- Forearm pronation/supination, fine wrist/finger ROM (needs Hand Landmarker — stretch)
- True 3D rotation angles (transverse plane is depth-limited → Low/Coarse)
- Manual muscle testing / strength, resisted tests (require physical force — impossible remotely)
- Joint end-feel, palpation, special orthopedic tests requiring clinician touch

---

## Accuracy pipeline (Part A — "most accurate" with the Full model)
A processing layer inserted between `poseEngine.estimate()` and every consumer:

1. **One-Euro filter** — adaptive low-pass on world+screen landmark streams;
   removes jitter without lag on fast motion.
2. **Hold-to-measure aggregator** — a measurement window: patient holds end-range,
   engine takes the **median of N high-confidence frames** (countdown + "hold
   steady" cue). The logged number is aggregated, not instantaneous.
3. **Segment-length sanity check** — limb lengths are constant; frames whose
   thigh/upper-arm length deviates from the patient's running median are
   depth-untrustworthy → down-weighted/dropped.
4. **Confidence weighting + outlier rejection** — weight each frame's angle by
   landmark visibility; reject statistical outliers before aggregating.
5. **Angular-velocity gating** — accept end-range readings only when the joint has
   actually paused (velocity ≈ 0), not mid-swing.

## Calibration (Part B — new subsystem, per session)
`CalibrationState` captured up-front, applied to every measurement:

1. **Neutral-zero (anatomical)** — capture the patient's true neutral (arms at
   side, looking forward). ROM measured relative to *this patient's* zero, not
   geometric zero. **Biggest accuracy win.**
2. **Automatic scale** — estimate metric scale from stable anthropometric
   references (biacromial width, head size) without any user input.
3. **Camera geometry** — estimate camera height/tilt from the neutral capture to
   correct perspective foreshortening.
4. **Multi-view reference** — capture front + side reference → personalized body
   frame + auto-detect which side faces the camera.
5. **Gating** — calibration is a gate before Start (skippable with an
   "uncalibrated — reduced accuracy" banner); re-calibrate anytime.

## Multiple observations (Part C — workflow)
1. **Explicit "Capture observation"** button (uses hold-to-measure). Multiple
   captures per movement allowed (pre/post, best-of-3).
2. **Observation list panel** — review / re-measure / delete / reorder / per-obs
   note, live during the session.
3. **Assessment protocols** — named ordered batteries (Cervical screen, Shoulder
   work-up, Lower-limb ROM…); guided auto-advance flow.
4. **Bilateral flow** — "left then right" one-tap, auto-pairs sides + computes
   asymmetry.

## Persistence (Part D-store — SQLite)
Main-process DB module + typed IPC. Tables:
- `patients(id, ref, name?, age?, sex?, created_at)`
- `sessions(id, patient_id, started_at, ended_at, duration_min, notes)`
- `observations(id, session_id, region, side, movement, plane, view_used, reps,
  rom_min, rom_max, excursion, target_rom, normative_pct, asymmetry,
  compensation_flags, reliability, quality_flags, posture_value, note, snapshot_path?, captured_at)`
- `calibrations(id, session_id, neutral_json, scale, camera_json, created_at)`
Migrations + versioning. Cross-session **trend** queries per patient+movement.

## Derived analytics (Part D-analytics)
Computed from observations:
- **ROM vs normative** — % of AAOS/AMA norm + deficit, age/sex-adjusted.
- **Bilateral asymmetry index** — L vs R %.
- **Compensation detection** — e.g. trunk lean during shoulder abduction, pelvic
  hike during hip flexion.
- **Movement quality** — smoothness/jerk, rep-to-rep consistency.
- **Trend** — change vs previous sessions (from SQLite).

## Overlay / skeleton completeness (Part E-overlay)
**Observed in V1 testing: neck and back/spine points do not display.** Root cause:
BlazePose's 33 landmarks contain **no neck and no spine/back points** — the
overlay only draws the two side trunk lines (shoulder→hip). Fix by drawing a
**derived skeleton layer**:
- **Neck** = mid-ear → mid-shoulder (C7/cervicothoracic proxy point).
- **Spine / back midline** = mid-shoulder → mid-hip (with a mid-trunk point).
- **Pelvis center** = mid-hip point.
- Render these derived points + segments alongside the 33 raw landmarks, styled
  consistently, and gate them on the underlying landmarks' visibility.
This also feeds posture scans (kyphosis/lordosis/scoliosis need a spine midline).

## App-level (Part E)
- Patient demographics → normative comparison.
- Enhanced summary/report: narrative + asymmetry/normative tables, **print/PDF**.
- Annotated snapshot per observation (explicit export).
- Settings: smoothing params, thresholds, calibration + data management.
- Zoho push-ready JSON (Phase 3 hook).

---

## File layout (new / changed)
```
src/shared/
  types.ts                 # + CalibrationState, Protocol, Patient, extended Observation/MovementDef
  config/
    movements.json         # expanded catalogue (see catalogue below)
    normative.json         # age/sex ROM norms
    protocols.json         # assessment batteries
    compensations.json     # compensation rules per movement
src/engine/
  accuracy/                # WS1: oneEuro, aggregator, sanityCheck, velocityGate
  calibration/             # WS2: neutralZero, autoScale, cameraGeom, multiView
  analytics/               # WS3: asymmetry, normative, compensation, quality
  pose/ …                  # + new movement measurement fns
src/main/
  db/                      # WS4: schema, migrations, repo, ipc
src/renderer/
  session/                 # WS5: capture, ObservationList, protocol flow, bilateral
  ui/                      # WS6: CalibrationWizard, Demographics, Settings, Report
  report/                  # WS6: PDF/print + narrative
```

## Phasing
- **Phase 0 (serial):** freeze contracts (types), config schemas, SQLite schema,
  accuracy-filter interface. Everything else compiles against these.
- **Phase 1 (6 parallel agents, disjoint folders):** WS1 accuracy · WS2
  calibration · WS3 catalogue+analytics · WS4 persistence · WS5 workflow UI ·
  WS6 shell/report/settings.
- **Phase 2 (serial):** integrate, wire calibration→accuracy→analytics→store→UI,
  validate.

## Validation
- Synthetic known-angle fixtures extended to filter + calibration + analytics.
- Golden test: printed goniometer/protractor at known angles within tolerance.
- Trend/persistence round-trip test against SQLite.
- **Skeleton-completeness check (regression from V1):** in a live front view AND
  a live side view, verify that every expected point/segment renders — raw
  landmarks (shoulders, elbows, wrists, hips, knees, ankles, face) AND the new
  derived ones (**neck, spine/back midline, pelvis center**). Confirm points
  correctly drop out only when genuinely occluded (far side in side view), not
  everywhere. Manual QA checklist + a screenshot per view.
```
```
