/* Synthetic pose fixtures with known ground-truth geometry for unit tests.
   World landmarks are metric (metres), origin ~mid-hip; screen landmarks are
   normalised [0,1] image coords (y grows downward). */
import type { Landmark2D, PoseResult, WorldLandmark } from '../../../shared/types'
import { PoseLandmark } from '../../../shared/types'

/** A fully-visible landmark array of length 33, all at origin. */
function blankWorld(): WorldLandmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 1 }))
}
function blankScreen(): Landmark2D[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }))
}

export function makePose(
  set: (world: WorldLandmark[], screen: Landmark2D[]) => void,
  present = true
): PoseResult {
  const world = blankWorld()
  const screen = blankScreen()
  set(world, screen)
  return { world, screen, timestampMs: 0, present }
}

/** Set a world landmark position (keeps visibility = 1). */
export function setW(
  world: WorldLandmark[],
  i: PoseLandmark,
  x: number,
  y: number,
  z: number,
  visibility = 1
): void {
  world[i] = { x, y, z, visibility }
}

export function setS(
  screen: Landmark2D[],
  i: PoseLandmark,
  x: number,
  y: number,
  visibility = 1
): void {
  screen[i] = { x, y, z: 0, visibility }
}

export { PoseLandmark }
