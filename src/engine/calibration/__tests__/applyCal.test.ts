import { describe, it, expect } from 'vitest'
import type { CalibrationState, NeutralCapture } from '@shared/types'
import { getMovement } from '@shared/config/config'
import { standingPose } from './fixtures'
import { applyCalibration, emptyCalibration } from '../applyCal'
import { captureNeutral } from '../neutralZero'

const elbow = getMovement('elbow_flexion_extension')!
const cvaPosture = getMovement('neck_forward_head_cva')!

function calibrated(anglesById: Record<string, number>): CalibrationState {
  const neutral: NeutralCapture = {
    anglesById,
    postureBaseline: {},
    capturedAt: 0,
    confidence: 1
  }
  return {
    neutral,
    scale: null,
    camera: null,
    reference: null,
    calibrated: true,
    createdAt: 0
  }
}

describe('applyCalibration', () => {
  it('subtracts the neutral offset for rom movements', () => {
    const cal = calibrated({ [elbow.id]: 170 })
    expect(applyCalibration(200, elbow, cal)).toBe(30)
    expect(applyCalibration(170, elbow, cal)).toBe(0)
  })

  it('is identity when calibration is null or uncalibrated', () => {
    expect(applyCalibration(123.4, elbow, null)).toBe(123.4)
    expect(applyCalibration(123.4, elbow, emptyCalibration())).toBe(123.4)
  })

  it('is identity for posture movements (they compare to postureBaseline)', () => {
    const cal = calibrated({ [cvaPosture.id]: 52 })
    expect(applyCalibration(48, cvaPosture, cal)).toBe(48)
  })

  it('is identity when no offset exists for the movement', () => {
    const cal = calibrated({ some_other_movement: 10 })
    expect(applyCalibration(90, elbow, cal)).toBe(90)
  })

  it('end-to-end: a captured neutral zeroes the neutral pose itself', () => {
    const frames = [0, 1, 2, 3, 4].map((i) => standingPose({ timestampMs: i * 33 }))
    const neutral = captureNeutral(frames)!
    const cal: CalibrationState = {
      neutral,
      scale: null,
      camera: null,
      reference: null,
      calibrated: true,
      createdAt: 0
    }
    const neutralElbow = neutral.anglesById[elbow.id]
    expect(neutralElbow).toBeDefined()
    // Re-measuring the same neutral angle after calibration reads ~0°.
    expect(applyCalibration(neutralElbow, elbow, cal)).toBeCloseTo(0, 6)
  })

  it('emptyCalibration starts uncalibrated and empty', () => {
    const empty = emptyCalibration()
    expect(empty.calibrated).toBe(false)
    expect(empty.neutral).toBeNull()
    expect(empty.scale).toBeNull()
    expect(empty.camera).toBeNull()
    expect(empty.reference).toBeNull()
  })
})
