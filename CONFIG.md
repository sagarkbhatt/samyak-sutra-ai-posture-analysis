# Configuration Guide — Movements (D2) &amp; Thresholds (D3)

The app's clinical behaviour is driven by **two JSON files**. You can retune the whole tool —
which movements appear, what they measure, the target ranges, and the posture cut-offs — **without
touching any code**.

| File | What it controls |
|---|---|
| [`src/shared/config/movements.json`](src/shared/config/movements.json) | **D2** — the Region → Movement list, what each movement tracks, its required camera view, the positioning script, and its target ROM. |
| [`src/shared/config/thresholds.json`](src/shared/config/thresholds.json) | **D3** — posture cut-offs (forward head, tilt, shoulder level), landmark-visibility gate, and view tolerance. |

> **Applying changes:** in development, save the file and restart `npm run dev`. For a packaged
> build, re-run `npm run build`. The files are validated on load — a malformed entry throws a
> clear error at startup rather than failing silently.

The app ships today with **standard clinical defaults** (AAOS/AMA ROM norms and common posture
literature values). Treat them as a starting point and adjust to your clinic's conventions.

---

## 1. Editing thresholds (D3) — `thresholds.json`

The simplest edits. Each value is a number; the `_`-prefixed keys next to them are inline docs and
are ignored by the app.

| Key | Meaning | Default |
|---|---|---|
| `cvaForwardHeadDeg` | Craniovertebral angle cut-off. A reading **below** this flags forward head posture. Normal standing CVA ≈ 50–55°. | `50` |
| `shoulderLevelDeg` | Shoulder-line tilt from horizontal (deg). **Above** this = uneven shoulders. | `2` |
| `lateralNeckTiltDeg` | Ear-line tilt from horizontal (deg). **Above** this = resting neck tilt. | `3` |
| `pelvicTiltDeg` | Hip-line deviation (deg). **Above** this = pelvic tilt (low confidence). | `5` |
| `minVisibility` | 0–1 minimum landmark visibility to trust a reading. Raise for stricter gating; lower if readings drop out too easily. | `0.5` |
| `viewToleranceDeg` | Facing-angle band. `≤` this from front-on = "front"; the mirror band = "side"; between = "angled" (view-specific readings greyed out). | `25` |

**Example — make forward-head detection stricter and shoulder-level more forgiving:**
```json
"cvaForwardHeadDeg": 52,
"shoulderLevelDeg": 3
```

---

## 2. Editing the movement list (D2) — `movements.json`

Each entry in the `movements` array is one selectable movement. Full field reference:

| Field | Type | Purpose |
|---|---|---|
| `id` | string | Unique, stable identifier (snake_case). Used internally; don't reuse across entries. |
| `region` | Region | Grouping in the Region picker. One of: `neck`, `shoulder`, `elbow`, `trunk`, `hip`, `knee`, `ankle`, `posture`. *(Adding a NEW region needs a small code change — see §4.)* |
| `label` | string | Display name shown in the Movement picker and summary (e.g. `"Flexion"`). |
| `plane` | `sagittal` \| `frontal` \| `transverse` | The anatomical plane the movement happens in. Shown in the summary. |
| `requiredView` | `front` \| `side` | Camera view needed for a reliable reading. Drives the live view indicator and grey-out. |
| `sides` | array | `["left","right"]` for one-sided movements (shows a Left/Right selector), or `[]` for centre-line movements (neck, trunk flexion, posture). |
| `kind` | `rom` \| `posture` | `rom` = dynamic range-of-motion (tracks min/max/reps). `posture` = a single held static reading. |
| `instruction` | string | The scripted positioning cue the doctor relays; appears in a banner when the movement is selected. |
| `targetRom` | `[min, max]` | Expected clinical ROM in degrees. Shown as "Target min to max" in the summary. For `posture` items, use the normal range (e.g. CVA `[50, 60]`) or `[0, 0]`. |
| `reliability` | `high` \| `medium` \| `low` | Baseline confidence in the correct view. The app may downgrade it live for a wrong/angled view. Depth-heavy (transverse) movements should be `medium`/`low`. |
| `joints` | object | The landmark triple(s) whose angle is measured — see below. |

### The `joints` field

The engine measures the **angle at `vertex`** between the rays to `a` and `b`, using MediaPipe
landmark **indices** (see the table in §3):

```json
"joints": {
  "left":  { "vertex": 25, "a": 23, "b": 27 },   // left knee angle: hip–knee–ankle
  "right": { "vertex": 26, "a": 24, "b": 28 }
}
```

- One-sided movements (`sides: ["left","right"]`) provide a `"left"` and a `"right"` entry.
- Centre-line movements (`sides: []`) provide a single `"center"` entry.

### Adding a new movement (within an existing region)

Copy an existing entry of the same region and edit it. Example — add **wrist flexion/extension**
would need a wrist region (§4); but adding, say, a second **hip** movement is drop-in:

```json
{
  "id": "hip_extension",
  "region": "hip",
  "label": "Extension",
  "plane": "sagittal",
  "requiredView": "side",
  "sides": ["left", "right"],
  "kind": "rom",
  "instruction": "Please stand side-on, holding support, and move your straight leg backward.",
  "targetRom": [0, 30],
  "reliability": "medium",
  "joints": {
    "left":  { "vertex": 23, "a": 11, "b": 25 },
    "right": { "vertex": 24, "a": 12, "b": 26 }
  }
}
```

Save, restart the app — it appears under **Hip** automatically.

---

## 3. MediaPipe landmark index reference

`vertex` / `a` / `b` use these BlazePose indices (full enum in
[`src/shared/types.ts`](src/shared/types.ts) → `PoseLandmark`):

| # | Landmark | # | Landmark | # | Landmark |
|---|---|---|---|---|---|
| 0 | nose | 11 | left shoulder | 23 | left hip |
| 7 | left ear | 12 | right shoulder | 24 | right hip |
| 8 | right ear | 13 | left elbow | 25 | left knee |
| 9 | mouth left | 14 | right elbow | 26 | right knee |
| 10 | mouth right | 15 | left wrist | 27 | left ankle |
| | | 16 | right wrist | 28 | right ankle |
| | | 19 | left index | 31 | left foot index |
| | | 20 | right index | 32 | right foot index |

*(Eyes 1–6, pinky 17–18, thumb 21–22, heel 29–30 exist too — see the enum.)*

**Tip:** pick the triple that makes the tracked joint the vertex, with `a` and `b` on the two
segments that form the clinical angle (e.g. knee flexion = hip → **knee** → ankle).

---

## 4. Adding a brand-new region (small code change)

Regions are a typed set, so a new one (e.g. `wrist`) needs two one-line code edits in addition to
the JSON:

1. **`src/shared/types.ts`** — add it to the `Region` union:
   ```ts
   export type Region = 'neck' | 'shoulder' | 'elbow' | 'trunk' | 'hip' | 'knee' | 'ankle' | 'wrist' | 'posture'
   ```
2. **`src/shared/config/config.ts`** — add its display label to `REGION_LABELS`:
   ```ts
   wrist: 'Wrist',
   ```
3. Add the movement(s) with `"region": "wrist"` in `movements.json`.

Run `npm run typecheck` to confirm, then restart.

---

## 5. Important caveat — measured angle vs. clinical ROM

The tool reports the **raw geometric angle** at the landmark triple (min/max/excursion over the
movement). Standard goniometry expresses ROM from an anatomical **neutral = 0°** convention, which
does not always equal the raw landmark angle (e.g. a straight elbow reads ~180° geometrically, not
0°). So:

- `targetRom` values are **clinical reference norms** for the doctor to compare against by eye.
- The **excursion** (max − min) is the most directly comparable number, since it's view- and
  offset-independent.
- This is a movement-tracking **aid**, not a certified goniometer (per the PRD). For per-joint
  zeroing/calibration, treat that as a future enhancement.

When in doubt, trust the doctor's clinical judgement over the raw number — which is exactly the
human-in-the-loop design the tool is built around.
