import { describe, it, expect } from 'vitest'
import { RepCounter, RomTracker } from '../reps'

/** Build a smooth flex-then-return cycle between lo and hi (inclusive peaks). */
function cycle(lo: number, hi: number, steps = 10): number[] {
  const up: number[] = []
  const down: number[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    up.push(lo + (hi - lo) * t)
    down.push(hi - (hi - lo) * t)
  }
  return [...up, ...down.slice(1)]
}

describe('RepCounter', () => {
  it('counts one rep per flex-then-return cycle', () => {
    const rc = new RepCounter({ hysteresisDeg: 8 })
    let count = 0
    for (let r = 0; r < 3; r++) {
      for (const v of cycle(10, 120)) count = rc.update(v)
    }
    expect(count).toBe(3)
  })

  it('ignores jitter below the excursion threshold', () => {
    const rc = new RepCounter({ hysteresisDeg: 8, minExcursionDeg: 40 })
    let count = 0
    // Small wobbles of ±5° around 30° — well under 40° excursion.
    for (const v of [30, 33, 28, 34, 27, 31, 29, 30, 32, 28]) count = rc.update(v)
    expect(count).toBe(0)
  })

  it('reset clears the count', () => {
    const rc = new RepCounter({ hysteresisDeg: 8 })
    for (const v of cycle(10, 120)) rc.update(v)
    expect(rc.count).toBe(1)
    rc.reset()
    expect(rc.count).toBe(0)
  })

  it('ignores non-finite samples', () => {
    const rc = new RepCounter()
    expect(rc.update(NaN)).toBe(0)
  })
})

describe('RomTracker', () => {
  it('tracks current, min, max, excursion and reps', () => {
    const t = new RomTracker({ hysteresisDeg: 8 })
    let state = t.state
    for (const v of cycle(5, 145)) state = t.update(v)

    expect(state.minDeg).toBeCloseTo(5, 5)
    expect(state.maxDeg).toBeCloseTo(145, 5)
    expect(state.excursionDeg).toBeCloseTo(140, 5)
    expect(state.currentDeg).toBeCloseTo(5, 5) // ends back at the bottom
    expect(state.reps).toBe(1)
  })

  it('accumulates min/max across multiple cycles', () => {
    const t = new RomTracker({ hysteresisDeg: 8 })
    for (const v of cycle(20, 90)) t.update(v)
    for (const v of cycle(10, 130)) t.update(v)
    const s = t.state
    expect(s.minDeg).toBeCloseTo(10, 5)
    expect(s.maxDeg).toBeCloseTo(130, 5)
    expect(s.excursionDeg).toBeCloseTo(120, 5)
    expect(s.reps).toBe(2)
  })

  it('reset returns to a clean zero state', () => {
    const t = new RomTracker()
    for (const v of cycle(10, 120)) t.update(v)
    t.reset()
    const s = t.state
    expect(s.minDeg).toBe(0)
    expect(s.maxDeg).toBe(0)
    expect(s.excursionDeg).toBe(0)
    expect(s.reps).toBe(0)
  })
})
