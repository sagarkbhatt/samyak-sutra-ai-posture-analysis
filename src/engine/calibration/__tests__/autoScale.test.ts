import { describe, it, expect } from 'vitest'
import { standingPose, hide, PoseLandmark } from './fixtures'
import { estimateScale, BIACROMIAL_MEAN_M } from '../autoScale'

describe('estimateScale', () => {
  it('recovers scale 1 from a skeleton built at population-mean widths', () => {
    const frames = [0, 1, 2].map((i) => standingPose({ timestampMs: i * 33 }))
    const scale = estimateScale(frames)
    expect(scale.method).toBe('anthropometric')
    expect(scale.metersPerWorldUnit).toBeCloseTo(1, 3)
    expect(scale.biacromialM).toBeCloseTo(BIACROMIAL_MEAN_M, 3)
    // All three references agree exactly → full confidence.
    expect(scale.confidence).toBeGreaterThan(0.9)
  })

  it('recovers scale 2 from a half-size world skeleton (known biacromial width)', () => {
    const frames = [0, 1, 2].map((i) => standingPose({ worldScale: 0.5, timestampMs: i * 33 }))
    const scale = estimateScale(frames)
    expect(scale.metersPerWorldUnit).toBeCloseTo(2, 3)
    // The corrected biacromial width lands back on the population mean.
    expect(scale.biacromialM).toBeCloseTo(BIACROMIAL_MEAN_M, 3)
  })

  it('lowers confidence when the references disagree', () => {
    const frames = [0, 1, 2].map((i) =>
      standingPose({
        timestampMs: i * 33,
        mutate: (world) => {
          // Blow the hip width out to 0.40 m → hip reference contradicts the rest.
          world[PoseLandmark.LEFT_HIP].x = 0.2
          world[PoseLandmark.RIGHT_HIP].x = -0.2
        }
      })
    )
    const agreeing = estimateScale([standingPose(), standingPose(), standingPose()])
    const disagreeing = estimateScale(frames)
    expect(disagreeing.confidence).toBeLessThan(agreeing.confidence)
  })

  it('still estimates from the remaining references when one pair is occluded', () => {
    const frames = [0, 1, 2].map((i) => {
      const pose = standingPose({ timestampMs: i * 33 })
      hide(pose, [PoseLandmark.LEFT_EAR, PoseLandmark.RIGHT_EAR])
      return pose
    })
    const scale = estimateScale(frames)
    expect(scale.method).toBe('anthropometric')
    expect(scale.metersPerWorldUnit).toBeCloseTo(1, 3)
    // Two of three references → confidence capped below the full-agreement case.
    expect(scale.confidence).toBeLessThan(1)
    expect(scale.confidence).toBeGreaterThan(0)
  })

  it('falls back to the default estimate when insufficient', () => {
    expect(estimateScale([])).toEqual({
      metersPerWorldUnit: 1,
      biacromialM: null,
      confidence: 0,
      method: 'default'
    })
    const absent = { ...standingPose(), present: false }
    expect(estimateScale([absent]).method).toBe('default')

    const occluded = standingPose()
    hide(occluded, [
      PoseLandmark.LEFT_SHOULDER,
      PoseLandmark.RIGHT_SHOULDER,
      PoseLandmark.LEFT_HIP,
      PoseLandmark.RIGHT_HIP,
      PoseLandmark.LEFT_EAR,
      PoseLandmark.RIGHT_EAR
    ])
    expect(estimateScale([occluded]).method).toBe('default')
  })
})
