/* Unit tests for the pure V2 session reducer (WS5, Plan Part C):
   append vs log semantics, delete/reorder/note, patient + calibration,
   and the protocol runner including 'both' (bilateral) step pairing. */
import { describe, it, expect } from 'vitest'
import type { CalibrationState, Observation, PatientRecord, Protocol } from '../../../shared/types'
import {
  initialStoreState,
  sessionReducer,
  type SessionAction,
  type SessionStoreState
} from '../sessionStore'

/** Minimal valid ROM observation for a movement+side. */
function obs(movement: string, side: Observation['side'], romMax = 90): Observation {
  return {
    region: 'shoulder',
    side,
    movement,
    plane: 'sagittal',
    view_used: 'side',
    reps: 0,
    rom_min: 0,
    rom_max: romMax,
    excursion: romMax,
    target_rom: [0, 180],
    reliability: 'high',
    quality_flags: []
  }
}

/** Run a sequence of actions from the initial state. */
function run(...actions: SessionAction[]): SessionStoreState {
  return actions.reduce(sessionReducer, initialStoreState)
}

const protocol: Protocol = {
  id: 'test_battery',
  label: 'Test battery',
  description: 'center step, then a bilateral step, then a right-only step',
  steps: [
    { movementId: 'neck_flexion_extension', side: 'center' },
    { movementId: 'shoulder_abduction', side: 'both' },
    { movementId: 'elbow_flexion_extension', side: 'right' }
  ]
}

describe('sessionReducer — V1 semantics preserved', () => {
  it('logObservation replaces an existing observation of the same movement', () => {
    const s = run(
      { type: 'start' },
      { type: 'logObservation', obs: obs('flexion', 'right', 80) },
      { type: 'logObservation', obs: obs('flexion', 'right', 95) }
    )
    expect(s.session.observations).toHaveLength(1)
    expect(s.session.observations[0].rom_max).toBe(95)
  })

  it('start clears observations and marks the session running', () => {
    const s = run({ type: 'appendObservation', obs: obs('flexion', 'right') }, { type: 'start' })
    expect(s.session.status).toBe('running')
    expect(s.session.observations).toHaveLength(0)
  })
})

describe('sessionReducer — appendObservation (explicit captures)', () => {
  it('appends every capture, never deduping the same movement+side', () => {
    const s = run(
      { type: 'appendObservation', obs: obs('flexion', 'right', 80) },
      { type: 'appendObservation', obs: obs('flexion', 'right', 95) },
      { type: 'appendObservation', obs: obs('flexion', 'right', 88) }
    )
    expect(s.session.observations).toHaveLength(3)
    expect(s.session.observations.map((o) => o.rom_max)).toEqual([80, 95, 88])
  })

  it('deleteObservation removes exactly the indexed row (bounds-checked)', () => {
    const three = run(
      { type: 'appendObservation', obs: obs('a', 'left') },
      { type: 'appendObservation', obs: obs('b', 'left') },
      { type: 'appendObservation', obs: obs('c', 'left') }
    )
    const s = sessionReducer(three, { type: 'deleteObservation', index: 1 })
    expect(s.session.observations.map((o) => o.movement)).toEqual(['a', 'c'])
    // Out-of-range delete is a no-op.
    expect(sessionReducer(s, { type: 'deleteObservation', index: 9 })).toBe(s)
  })

  it('reorderObservation moves a row and ignores out-of-range indices', () => {
    const three = run(
      { type: 'appendObservation', obs: obs('a', 'left') },
      { type: 'appendObservation', obs: obs('b', 'left') },
      { type: 'appendObservation', obs: obs('c', 'left') }
    )
    const moved = sessionReducer(three, { type: 'reorderObservation', from: 2, to: 0 })
    expect(moved.session.observations.map((o) => o.movement)).toEqual(['c', 'a', 'b'])
    expect(sessionReducer(moved, { type: 'reorderObservation', from: 0, to: 5 })).toBe(moved)
    expect(sessionReducer(moved, { type: 'reorderObservation', from: 1, to: 1 })).toBe(moved)
  })

  it('setObservationNote patches only the note of the indexed row', () => {
    const s = run(
      { type: 'appendObservation', obs: obs('a', 'left') },
      { type: 'appendObservation', obs: obs('b', 'left') },
      { type: 'setObservationNote', index: 1, note: 'guarded at end-range' }
    )
    expect(s.session.observations[0].note).toBeUndefined()
    expect(s.session.observations[1].note).toBe('guarded at end-range')
    expect(s.session.observations[1].movement).toBe('b')
  })
})

describe('sessionReducer — patient & calibration', () => {
  const patient: PatientRecord = { id: 1, ref: 'AB-01', created_at: 0 }
  const calibration: CalibrationState = {
    neutral: null,
    scale: null,
    camera: null,
    reference: null,
    calibrated: false,
    createdAt: 0
  }

  it('setPatient / setCalibration store and clear their slices', () => {
    let s = run({ type: 'setPatient', patient }, { type: 'setCalibration', calibration })
    expect(s.patient).toBe(patient)
    expect(s.calibration).toBe(calibration)
    s = sessionReducer(s, { type: 'setPatient', patient: null })
    expect(s.patient).toBeNull()
  })

  it('reset clears the session + protocol run but keeps patient/calibration', () => {
    const s = run(
      { type: 'setPatient', patient },
      { type: 'setCalibration', calibration },
      { type: 'start' },
      { type: 'appendObservation', obs: obs('flexion', 'right') },
      { type: 'startProtocol', protocol },
      { type: 'reset' }
    )
    expect(s.session.status).toBe('idle')
    expect(s.session.observations).toHaveLength(0)
    expect(s.protocolRun).toBeNull()
    expect(s.patient).toBe(patient)
    expect(s.calibration).toBe(calibration)
  })
})

describe('sessionReducer — protocol runner', () => {
  it('startProtocol arms step 0 with its side', () => {
    const s = run({ type: 'startProtocol', protocol })
    expect(s.protocolRun).not.toBeNull()
    expect(s.protocolRun?.stepIndex).toBe(0)
    expect(s.protocolRun?.pendingSide).toBe('center')
    expect(s.protocolRun?.done).toBe(false)
  })

  it("a 'both' step visits left then right before moving on", () => {
    let s = run({ type: 'startProtocol', protocol }, { type: 'advanceProtocol' })
    // Now on the 'both' step — left half first.
    expect(s.protocolRun?.stepIndex).toBe(1)
    expect(s.protocolRun?.pendingSide).toBe('left')

    s = sessionReducer(s, { type: 'advanceProtocol' })
    // Same step, right half.
    expect(s.protocolRun?.stepIndex).toBe(1)
    expect(s.protocolRun?.pendingSide).toBe('right')

    s = sessionReducer(s, { type: 'advanceProtocol' })
    // Past the pair → the right-only step.
    expect(s.protocolRun?.stepIndex).toBe(2)
    expect(s.protocolRun?.pendingSide).toBe('right')
    expect(s.protocolRun?.done).toBe(false)
  })

  it('advancing past the last step finishes the run (and stays finished)', () => {
    let s = run(
      { type: 'startProtocol', protocol },
      { type: 'advanceProtocol' }, // -> both/left
      { type: 'advanceProtocol' }, // -> both/right
      { type: 'advanceProtocol' }, // -> right-only step
      { type: 'advanceProtocol' } // -> past the end
    )
    expect(s.protocolRun?.done).toBe(true)
    expect(s.protocolRun?.pendingSide).toBeNull()
    const after = sessionReducer(s, { type: 'advanceProtocol' })
    expect(after.protocolRun).toEqual(s.protocolRun)
  })

  it('stopProtocol clears the run', () => {
    const s = run({ type: 'startProtocol', protocol }, { type: 'stopProtocol' })
    expect(s.protocolRun).toBeNull()
  })
})
