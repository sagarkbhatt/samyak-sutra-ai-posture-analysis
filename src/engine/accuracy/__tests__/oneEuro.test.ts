/* One-Euro landmark filter: jitter suppression without ramp lag, gap reset,
   present=false passthrough, immutability, dual-stream coverage. */
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/types'
import type { PoseResult } from '@shared/types'
import { createLandmarkFilter } from '../index'
import { GAP_RESET_MS, OneEuroLandmarkFilter } from '../oneEuro'
import { makePose, seededRandom, setW, PoseLandmark } from './fixtures'

const FPS = 30
const DT_MS = 1000 / FPS

/** Pose whose LEFT_WRIST world x carries the signal (screen x mirrors it). */
function signalPose(value: number, timestampMs: number): PoseResult {
  return makePose((world, screen) => {
    setW(world, PoseLandmark.LEFT_WRIST, value, 0, 0)
    screen[PoseLandmark.LEFT_WRIST] = { x: value, y: 0.5, z: 0, visibility: 1 }
  }, timestampMs)
}

function wristWorldX(pose: PoseResult): number {
  return pose.world[PoseLandmark.LEFT_WRIST].x
}

describe('OneEuroLandmarkFilter', () => {
  it('reduces noise variance on a noisy sine while tracking the clean signal', () => {
    const filter = createLandmarkFilter(DEFAULT_SETTINGS)
    const rand = seededRandom(42)
    // A slow sweep (well below the 1 Hz minCutoff) with broadband jitter —
    // the clinical regime: the limb moves slowly / holds, the noise is fast.
    const amplitude = 0.1
    const freqHz = 0.05
    const noise = 0.03

    let noisyErr = 0
    let filteredErr = 0
    let count = 0
    for (let i = 0; i < 300; i++) {
      const tMs = i * DT_MS
      const clean = amplitude * Math.sin(2 * Math.PI * freqHz * (tMs / 1000))
      const noisy = clean + (rand() * 2 - 1) * noise
      const out = wristWorldX(filter.apply(signalPose(noisy, tMs)))
      if (i >= 30) {
        // Skip warm-up so seeding does not dominate the comparison.
        noisyErr += (noisy - clean) ** 2
        filteredErr += (out - clean) ** 2
        count++
      }
    }
    const noisyRmse = Math.sqrt(noisyErr / count)
    const filteredRmse = Math.sqrt(filteredErr / count)
    expect(filteredRmse).toBeLessThan(noisyRmse * 0.7)
  })

  it('keeps lag small under a fast ramp (adaptive cutoff opens up)', () => {
    const filter = createLandmarkFilter(DEFAULT_SETTINGS)
    const slopePerS = 0.5 // fast sweep in world units
    let lastIn = 0
    let lastOut = 0
    for (let i = 0; i <= 30; i++) {
      const tMs = i * DT_MS
      lastIn = slopePerS * (tMs / 1000)
      lastOut = wristWorldX(filter.apply(signalPose(lastIn, tMs)))
    }
    // Steady-state ramp lag of the filter must stay under ~200 ms of motion.
    expect(Math.abs(lastIn - lastOut)).toBeLessThan(slopePerS * 0.2)
  })

  it('adapts: higher beta yields less ramp lag than beta = 0', () => {
    const run = (beta: number): number => {
      const filter = new OneEuroLandmarkFilter({ minCutoff: 0.5, beta, dCutoff: 1 })
      let err = 0
      for (let i = 0; i <= 60; i++) {
        const tMs = i * DT_MS
        const input = 1.0 * (tMs / 1000)
        const out = wristWorldX(filter.apply(signalPose(input, tMs)))
        err = Math.abs(input - out)
      }
      return err
    }
    expect(run(1.0)).toBeLessThan(run(0))
  })

  it('resets state after a gap longer than GAP_RESET_MS', () => {
    const filter = createLandmarkFilter(DEFAULT_SETTINGS)
    for (let i = 0; i < 30; i++) {
      filter.apply(signalPose(0.5, i * DT_MS))
    }
    // Long dropout, then the wrist reappears somewhere else entirely.
    const tAfterGap = 30 * DT_MS + GAP_RESET_MS + 100
    const out = wristWorldX(filter.apply(signalPose(0.9, tAfterGap)))
    // A reseeded filter passes the first sample through; a stale one would
    // still be dragged toward 0.5.
    expect(out).toBeCloseTo(0.9, 10)
  })

  it('lags a jump when the gap is short (control for the gap-reset test)', () => {
    const filter = createLandmarkFilter(DEFAULT_SETTINGS)
    for (let i = 0; i < 30; i++) {
      filter.apply(signalPose(0.5, i * DT_MS))
    }
    const out = wristWorldX(filter.apply(signalPose(0.9, 30 * DT_MS)))
    expect(out).toBeGreaterThan(0.5)
    expect(out).toBeLessThan(0.9)
  })

  it('passes pose.present === false frames through untouched', () => {
    const filter = createLandmarkFilter(DEFAULT_SETTINGS)
    filter.apply(signalPose(0.5, 0))
    const absent: PoseResult = { world: [], screen: [], timestampMs: DT_MS, present: false }
    expect(filter.apply(absent)).toBe(absent)
  })

  it('returns a new PoseResult and never mutates the input', () => {
    const filter = createLandmarkFilter(DEFAULT_SETTINGS)
    filter.apply(signalPose(0.2, 0))
    const input = signalPose(0.6, DT_MS)
    const before = input.world[PoseLandmark.LEFT_WRIST].x
    const output = filter.apply(input)
    expect(output).not.toBe(input)
    expect(input.world[PoseLandmark.LEFT_WRIST].x).toBe(before)
    // The output IS filtered (lagging the step), proving it is not a copy.
    expect(output.world[PoseLandmark.LEFT_WRIST].x).not.toBe(before)
  })

  it('filters the screen stream too, and preserves visibility', () => {
    const filter = createLandmarkFilter(DEFAULT_SETTINGS)
    filter.apply(signalPose(0.2, 0))
    const out = filter.apply(signalPose(0.8, DT_MS))
    const screenX = out.screen[PoseLandmark.LEFT_WRIST].x
    expect(screenX).toBeGreaterThan(0.2)
    expect(screenX).toBeLessThan(0.8)
    expect(out.world[PoseLandmark.LEFT_WRIST].visibility).toBe(1)
    expect(out.screen[PoseLandmark.LEFT_WRIST].visibility).toBe(1)
  })

  it('reset() clears history so the next frame seeds cleanly', () => {
    const filter = createLandmarkFilter(DEFAULT_SETTINGS)
    for (let i = 0; i < 10; i++) filter.apply(signalPose(0.5, i * DT_MS))
    filter.reset()
    const out = wristWorldX(filter.apply(signalPose(0.9, 10 * DT_MS)))
    expect(out).toBeCloseTo(0.9, 10)
  })

  it('setParams takes effect without breaking filter continuity', () => {
    const filter = createLandmarkFilter(DEFAULT_SETTINGS)
    filter.apply(signalPose(0.5, 0))
    // Near-zero cutoff → extremely sluggish response to a step.
    filter.setParams({ minCutoff: 0.001, beta: 0, dCutoff: 1 })
    const out = wristWorldX(filter.apply(signalPose(1.0, DT_MS)))
    expect(out).toBeLessThan(0.52)
  })
})
