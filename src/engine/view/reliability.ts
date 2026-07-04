/* ============================================================
   Reliability gating (§8.6, §5, §8.5) — Agent 3.

   Compares the movement's requiredView to the live ViewEstimate:

     • Mismatch  → usable:false, reliability forced to 'low', and a
       doctor-facing nudge telling them how to reposition the patient.
       (§5 honest confidence: grey out rather than show a wrong number.)

     • Match     → usable:true, keep the movement's base reliability,
       but downgrade ONE notch when either the view estimate is
       low-confidence or the movement leans on depth/transverse
       (monocular z is the noisiest signal — §8.5).
   ============================================================ */
import type { GateReliability } from '../../shared/pipeline'
import type { Reliability, ReliabilityGate, ViewKind } from '../../shared/types'

/** Doctor-facing repositioning nudge for the view a movement needs. */
export function nudgeFor(view: ViewKind): string {
  switch (view) {
    case 'front':
      return 'Ask patient to face the camera'
    case 'side':
      return 'Ask patient to turn side-on'
    case 'angled':
      return 'Ask patient to turn at roughly 45° to the camera'
    default:
      return 'Ask patient to reposition'
  }
}

const RANK: Record<Reliability, number> = { coarse: 0, low: 1, medium: 2, high: 3 }
const ORDER: Reliability[] = ['coarse', 'low', 'medium', 'high']

/** Drop reliability by one notch, floored at 'low'. */
function downgrade(r: Reliability): Reliability {
  return ORDER[Math.max(0, RANK[r] - 1)]
}

/** Confidence below this makes even a matched view a shaky read. */
const LOW_CONFIDENCE = 0.4

export const gateReliability: GateReliability = (
  movement,
  view,
  baseReliability,
  thresholds
): ReliabilityGate => {
  const required = movement.requiredView

  // Exact view match is the clean path.
  let matched = view.view === required

  // Near a bucket boundary the estimate is fuzzy: treat an 'angled'
  // reading as acceptable for a front/side movement when the facing
  // angle is still within tolerance of that view's ideal, so we don't
  // grey out a borderline-but-fine pose.
  if (!matched && view.view === 'angled') {
    const tol = thresholds.viewToleranceDeg
    if (required === 'front' && view.facingDeg <= tol * 2) matched = true
    else if (required === 'side' && view.facingDeg >= 90 - tol * 2) matched = true
  }

  if (!matched) {
    return {
      usable: false,
      reliability: 'low',
      nudge: nudgeFor(required)
    }
  }

  // Matched — start from the movement's baseline reliability.
  let reliability = baseReliability

  // Downgrade one notch if the view estimate itself is shaky (§5) …
  const shakyView = view.confidence < LOW_CONFIDENCE
  // … or the movement leans on the depth-dominant transverse plane (§8.5).
  const depthDominant = movement.plane === 'transverse'

  if (shakyView || depthDominant) {
    reliability = downgrade(reliability)
  }

  return { usable: true, reliability }
}
