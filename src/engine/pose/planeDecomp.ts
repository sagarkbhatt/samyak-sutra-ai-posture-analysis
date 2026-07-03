/* ============================================================
   Plane decomposition (§8.5, §9.1–9.2).

   A joint motion is described by the moving distal segment (vertex → b in the
   JointSpec — e.g. shoulder→elbow for shoulder flexion). We express that
   segment in the patient's OWN body frame (up / mediolateral / ap) so the
   result is plane-aware, not camera-aware:

     up-component  = dot(seg, up)      (vertical axis)
     ml-component  = dot(seg, ml)      (mediolateral axis)
     ap-component  = dot(seg, ap)      (anterior-posterior axis)

   Anatomical planes (each = angle of the segment away from the up axis,
   projected into that plane):

     sagittal  : flexion/extension — segment tilts in the up–AP plane,
                 rotating about the mediolateral axis.
                 = atan2(ap, up)
     frontal   : abduction/adduction, lateral flexion — segment tilts in the
                 up–ML plane, rotating about the AP axis.
                 = atan2(ml, up)
     transverse: rotation — heading of the segment about the vertical axis in
                 the ML–AP plane. = atan2(ml, ap)

   Signed degrees are returned (sign encodes direction, e.g. flexion vs
   extension); UI/ROM tracking can take magnitude where a single-sided ROM is
   wanted.
   ============================================================ */
import type { DecomposeMovement } from '../../shared/pipeline'
import type {
  BodyFrame,
  JointSpec,
  MovementDef,
  PlaneComponents,
  PoseResult,
  Side,
  WorldLandmark
} from '../../shared/types'
import { PoseLandmark } from '../../shared/types'
import { THRESHOLDS } from '../../shared/config/config'
import { dot, normalize, RAD2DEG, sub, toVec } from '../../shared/geometry'
import type { Vec3 } from '../../shared/types'
import { jointAngle } from './angles'

const wv = (world: WorldLandmark[], i: PoseLandmark): Vec3 => toVec(world[i])

function visible(world: WorldLandmark[], indices: number[]): boolean {
  return indices.every(
    (i) => world[i] != null && world[i].visibility >= THRESHOLDS.minVisibility
  )
}

/** Resolve the JointSpec for a movement + side, falling back to 'center'. */
function specFor(movement: MovementDef, side: Side | 'center'): JointSpec | undefined {
  return movement.joints[side] ?? movement.joints.center
}

export const decomposeMovement: DecomposeMovement = (pose, frame, movement, side) => {
  const spec = specFor(movement, side)
  if (spec == null) return null
  const w = pose.world
  if (!pose.present || !visible(w, [spec.vertex, spec.b])) return null

  // Moving distal segment: vertex → b, in world space.
  const seg = normalize(sub(wv(w, spec.b), wv(w, spec.vertex)))

  // Express the segment in the patient's own basis.
  const up = dot(seg, frame.up)
  const ml = dot(seg, frame.mediolateral)
  const ap = dot(seg, frame.ap)

  return {
    sagittal: Math.atan2(ap, up) * RAD2DEG,
    frontal: Math.atan2(ml, up) * RAD2DEG,
    transverse: Math.atan2(ml, ap) * RAD2DEG
  }
}

/**
 * The single clinically-relevant angle for the movement's declared plane.
 *
 * - For joints whose two rays are both distal landmarks (elbow, knee, hip via
 *   thigh/shank, etc.) the goniometric convention is the interior angle at the
 *   vertex (jointAngle) — this is what a clinician reads off a goniometer, so
 *   we return that directly for `rom` movements that measure a limb angle.
 * - Where a movement is defined by a single segment sweeping through a plane
 *   (and the body frame is available), the plane component gives the excursion.
 *
 * We prefer the goniometric interior angle (frame-independent, robust to
 * monocular depth noise) and fall back to the plane component when only a
 * single segment is meaningful. Returns null when landmarks are missing.
 */
export function primaryAngle(
  pose: PoseResult,
  frame: BodyFrame | null,
  movement: MovementDef,
  side: Side | 'center'
): number | null {
  const spec = specFor(movement, side)
  if (spec == null) return null

  // Interior goniometric angle at the vertex (uses all three landmarks).
  const gonio = jointAngle(pose, spec)
  if (gonio != null) return gonio

  // Fallback: plane component magnitude in the movement's declared plane.
  if (frame == null) return null
  const planes = decomposeMovement(pose, frame, movement, side)
  if (planes == null) return null
  return Math.abs(planes[movement.plane])
}
