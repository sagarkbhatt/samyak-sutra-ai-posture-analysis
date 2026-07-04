/* Reliability gating tests (§8.6, §5, §8.5). */
import { describe, it, expect } from 'vitest'
import { gateReliability, nudgeFor } from '../reliability'
import { PoseLandmark } from '../../../shared/types'
import type {
  MovementDef,
  Thresholds,
  ViewEstimate,
  ViewKind,
  AnatomicalPlane
} from '../../../shared/types'

const THRESHOLDS: Thresholds = {
  cvaForwardHeadDeg: 50,
  shoulderLevelDeg: 2,
  lateralNeckTiltDeg: 3,
  pelvicTiltDeg: 4,
  minVisibility: 0.5,
  viewToleranceDeg: 25
}

function movement(
  requiredView: ViewKind,
  plane: AnatomicalPlane = 'sagittal'
): MovementDef {
  return {
    id: `m-${requiredView}-${plane}`,
    region: 'shoulder',
    label: 'Test movement',
    plane,
    requiredView,
    sides: ['left'],
    instruction: 'stand naturally',
    targetRom: [0, 180],
    reliability: 'high',
    kind: 'rom',
    joints: {
      left: {
        vertex: PoseLandmark.LEFT_SHOULDER,
        a: PoseLandmark.LEFT_HIP,
        b: PoseLandmark.LEFT_ELBOW
      }
    }
  }
}

const view = (v: ViewKind, facingDeg: number, confidence = 0.9): ViewEstimate => ({
  view: v,
  facingDeg,
  confidence
})

describe('nudgeFor', () => {
  it('returns a side nudge for side', () => {
    expect(nudgeFor('side')).toMatch(/side-on/i)
  })
  it('returns a front nudge for front', () => {
    expect(nudgeFor('front')).toMatch(/face the camera/i)
  })
  it('returns an oblique nudge for angled', () => {
    expect(nudgeFor('angled')).toMatch(/45/)
  })
})

describe('gateReliability', () => {
  it('greys out a side-required movement when the view is front + nudges', () => {
    const gate = gateReliability(movement('side'), view('front', 5), 'high', THRESHOLDS)
    expect(gate.usable).toBe(false)
    expect(gate.reliability).toBe('low')
    expect(gate.nudge).toMatch(/side-on/i)
  })

  it('greys out a front-required movement when the view is side + nudges', () => {
    const gate = gateReliability(movement('front'), view('side', 85), 'high', THRESHOLDS)
    expect(gate.usable).toBe(false)
    expect(gate.nudge).toMatch(/face the camera/i)
  })

  it('keeps base reliability when the view matches and confidence is high', () => {
    const gate = gateReliability(movement('side'), view('side', 85), 'high', THRESHOLDS)
    expect(gate.usable).toBe(true)
    expect(gate.reliability).toBe('high')
    expect(gate.nudge).toBeUndefined()
  })

  it('downgrades one notch when the view estimate is low-confidence', () => {
    const gate = gateReliability(movement('side'), view('side', 85, 0.2), 'high', THRESHOLDS)
    expect(gate.usable).toBe(true)
    expect(gate.reliability).toBe('medium')
  })

  it('downgrades a depth-dominant (transverse) movement even when matched', () => {
    const m = movement('front', 'transverse')
    const gate = gateReliability(m, view('front', 5), 'high', THRESHOLDS)
    expect(gate.usable).toBe(true)
    expect(gate.reliability).toBe('medium')
  })

  it('does not downgrade below coarse (the V2 floor)', () => {
    const gate = gateReliability(
      movement('front', 'transverse'),
      view('front', 5, 0.1),
      'low',
      THRESHOLDS
    )
    expect(gate.reliability).toBe('coarse')
  })

  it('floors at coarse', () => {
    const gate = gateReliability(
      movement('front', 'transverse'),
      view('front', 5, 0.1),
      'coarse',
      THRESHOLDS
    )
    expect(gate.reliability).toBe('coarse')
  })

  it('tolerates a borderline angled reading near the required view', () => {
    // angled but facingDeg still within 2×tol of front-on → usable
    const gate = gateReliability(movement('front'), view('angled', 40), 'high', THRESHOLDS)
    expect(gate.usable).toBe(true)
  })
})
