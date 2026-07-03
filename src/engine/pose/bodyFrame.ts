/* ============================================================
   Patient-local coordinate frame builder (§8.5).

     up           = normalize(mid-hip → mid-shoulder)
     mediolateral = normalize(right-hip → left-hip)
     ap           = normalize(cross(up, mediolateral))     (anterior-posterior)

   The three axes are re-orthogonalised (Gram-Schmidt style) so the returned
   basis is exactly orthonormal even when the raw hip/shoulder lines are not
   perpendicular. Origin = mid-hip (world space, metres).

   Returns null if hips/shoulders are missing or below the visibility gate so
   downstream measurements can be greyed out (§8.6).
   ============================================================ */
import type { BuildBodyFrame } from '../../shared/pipeline'
import type { Vec3, WorldLandmark } from '../../shared/types'
import { PoseLandmark } from '../../shared/types'
import { THRESHOLDS } from '../../shared/config/config'
import { allVisible, cross, midpoint, normalize, toVec } from '../../shared/geometry'

const wv = (world: WorldLandmark[], i: PoseLandmark): Vec3 => toVec(world[i])

export const buildBodyFrame: BuildBodyFrame = (pose) => {
  const w = pose.world
  const required = [
    PoseLandmark.LEFT_HIP,
    PoseLandmark.RIGHT_HIP,
    PoseLandmark.LEFT_SHOULDER,
    PoseLandmark.RIGHT_SHOULDER
  ]
  if (!pose.present || !allVisible(w, required, THRESHOLDS.minVisibility)) return null

  const midHip = midpoint(wv(w, PoseLandmark.LEFT_HIP), wv(w, PoseLandmark.RIGHT_HIP))
  const midShoulder = midpoint(
    wv(w, PoseLandmark.LEFT_SHOULDER),
    wv(w, PoseLandmark.RIGHT_SHOULDER)
  )

  // up: mid-hip → mid-shoulder
  const up = normalize([
    midShoulder[0] - midHip[0],
    midShoulder[1] - midHip[1],
    midShoulder[2] - midHip[2]
  ])
  // mediolateral: right-hip → left-hip
  const mlRaw = normalize([
    wv(w, PoseLandmark.LEFT_HIP)[0] - wv(w, PoseLandmark.RIGHT_HIP)[0],
    wv(w, PoseLandmark.LEFT_HIP)[1] - wv(w, PoseLandmark.RIGHT_HIP)[1],
    wv(w, PoseLandmark.LEFT_HIP)[2] - wv(w, PoseLandmark.RIGHT_HIP)[2]
  ])

  // Degenerate check: axes must not be collinear or zero-length.
  const ap0 = cross(up, mlRaw)
  if (ap0[0] === 0 && ap0[1] === 0 && ap0[2] === 0) return null

  // ap = up × mediolateral (anterior-posterior), then re-orthogonalise ml so the
  // basis is exactly orthonormal: ml = ap × up.
  const ap = normalize(ap0)
  const mediolateral = normalize(cross(ap, up))

  return { up, mediolateral, ap, origin: midHip }
}
