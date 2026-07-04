/* ============================================================
   Pose + biomechanics math engine — public API (Agent 2).
   Implements the pipeline contract (src/shared/pipeline.ts).
   ============================================================ */
export { createPoseEngine } from './poseEngine'
export { buildBodyFrame } from './bodyFrame'
export { decomposeMovement, primaryAngle } from './planeDecomp'
export {
  jointAngle,
  craniovertebralAngle,
  shoulderLevelDeg,
  lateralNeckTiltDeg,
  pelvicTiltDeg
} from './angles'
export { RepCounter, RomTracker } from './reps'
export type { RepCounterOptions } from './reps'
export { getMeasure, getScan, deriveSkeleton } from './measures'
