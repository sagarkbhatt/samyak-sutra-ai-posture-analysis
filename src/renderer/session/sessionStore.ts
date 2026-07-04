/* ============================================================
   Session lifecycle store (§8.1, Plan Part C) — React context +
   reducer implementing SessionApiV2 (ui-contracts). In-memory ONLY:
   nothing is persisted to disk here (privacy, §6) — SQLite persistence
   is wired at integration via window.api.db.

   V2 extends the V1 surface (kept intact — logObservation still
   dedupes/replaces per movement) with the explicit multi-capture
   workflow: appendObservation NEVER dedupes (pre/post, best-of-3),
   observations can be deleted / reordered / annotated, and the store
   owns the active patient, the session calibration and the live
   protocol run ('both' steps visit left then right, auto-paired).
   The reducer is pure (unit-tested in __tests__/sessionStore.test.ts).
   ============================================================ */
import React, {
  createContext,
  useContext,
  useMemo,
  useReducer,
  type ReactNode
} from 'react'
import type {
  CalibrationState,
  Observation,
  PatientRecord,
  Protocol,
  ProtocolStep,
  SessionState
} from '../../shared/types'
import type { ProtocolRun, SessionApiV2 } from '../../shared/ui-contracts'

/** Full reducer state: the V1 session slice + the V2 workflow slices. */
export interface SessionStoreState {
  session: SessionState
  patient: PatientRecord | null
  calibration: CalibrationState | null
  protocolRun: ProtocolRun | null
}

const initialSession: SessionState = {
  status: 'idle',
  startedAt: null,
  durationMin: 0,
  observations: [],
  notes: '',
  patientRef: ''
}

export const initialStoreState: SessionStoreState = {
  session: initialSession,
  patient: null,
  calibration: null,
  protocolRun: null
}

export type SessionAction =
  | { type: 'start' }
  | { type: 'end' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'logObservation'; obs: Observation }
  | { type: 'appendObservation'; obs: Observation }
  | { type: 'editObservation'; index: number; patch: Partial<Observation> }
  | { type: 'deleteObservation'; index: number }
  | { type: 'reorderObservation'; from: number; to: number }
  | { type: 'setObservationNote'; index: number; note: string }
  | { type: 'setNotes'; notes: string }
  | { type: 'setPatientRef'; ref: string }
  | { type: 'setPatient'; patient: PatientRecord | null }
  | { type: 'setCalibration'; calibration: CalibrationState | null }
  | { type: 'startProtocol'; protocol: Protocol }
  | { type: 'advanceProtocol' }
  | { type: 'stopProtocol' }
  | { type: 'reset' }

/** Two observations describe the same movement instance when region+side+movement match. */
function sameObservation(a: Observation, b: Observation): boolean {
  return a.region === b.region && a.side === b.side && a.movement === b.movement
}

function computeDurationMin(startedAt: number | null): number {
  if (startedAt == null) return 0
  const ms = Date.now() - startedAt
  return Math.max(0, Math.round(ms / 60000))
}

/** The side a step starts measuring: 'both' begins with the left half. */
function pendingSideFor(step: ProtocolStep): ProtocolRun['pendingSide'] {
  return step.side === 'both' ? 'left' : step.side
}

/** Fresh run state for a protocol (immediately done when it has no steps). */
function newProtocolRun(protocol: Protocol): ProtocolRun {
  const first = protocol.steps[0]
  if (!first) return { protocol, stepIndex: 0, pendingSide: null, done: true }
  return { protocol, stepIndex: 0, pendingSide: pendingSideFor(first), done: false }
}

/**
 * One "measured, next" tick of the protocol runner:
 *  • a 'both' step pending 'left' flips to 'right' (bilateral flow, Part C.4);
 *  • otherwise move to the next step (its own pendingSide), or finish when
 *    we step past the last one (done = true, stepIndex past the end).
 */
function advanceRun(run: ProtocolRun): ProtocolRun {
  if (run.done) return run
  const step = run.protocol.steps[run.stepIndex]
  if (step && step.side === 'both' && run.pendingSide === 'left') {
    return { ...run, pendingSide: 'right' }
  }
  const next = run.stepIndex + 1
  const nextStep = run.protocol.steps[next]
  if (!nextStep) return { ...run, stepIndex: next, pendingSide: null, done: true }
  return { ...run, stepIndex: next, pendingSide: pendingSideFor(nextStep), done: false }
}

/** Pure helper applying a change to the session slice only. */
function withSession(state: SessionStoreState, session: SessionState): SessionStoreState {
  return { ...state, session }
}

export function sessionReducer(
  state: SessionStoreState,
  action: SessionAction
): SessionStoreState {
  const s = state.session
  switch (action.type) {
    case 'start':
      return withSession(state, {
        ...s,
        status: 'running',
        startedAt: Date.now(),
        durationMin: 0,
        observations: []
      })

    case 'end':
      return withSession(state, {
        ...s,
        status: 'ended',
        durationMin: computeDurationMin(s.startedAt)
      })

    case 'pause':
      return s.status === 'running' ? withSession(state, { ...s, status: 'paused' }) : state

    case 'resume':
      return s.status === 'paused' ? withSession(state, { ...s, status: 'running' }) : state

    /* V1 semantics preserved: one row per movement — replace when it exists. */
    case 'logObservation': {
      const idx = s.observations.findIndex((o) => sameObservation(o, action.obs))
      if (idx >= 0) {
        const observations = s.observations.slice()
        observations[idx] = action.obs
        return withSession(state, { ...s, observations })
      }
      return withSession(state, { ...s, observations: [...s.observations, action.obs] })
    }

    /* V2: explicit captures always append — never dedupe/replace (Part C.1). */
    case 'appendObservation':
      return withSession(state, {
        ...s,
        observations: [...s.observations, action.obs]
      })

    case 'editObservation': {
      if (action.index < 0 || action.index >= s.observations.length) return state
      const observations = s.observations.slice()
      observations[action.index] = { ...observations[action.index], ...action.patch }
      return withSession(state, { ...s, observations })
    }

    case 'deleteObservation': {
      if (action.index < 0 || action.index >= s.observations.length) return state
      const observations = s.observations.filter((_, i) => i !== action.index)
      return withSession(state, { ...s, observations })
    }

    case 'reorderObservation': {
      const { from, to } = action
      const n = s.observations.length
      if (from < 0 || from >= n || to < 0 || to >= n || from === to) return state
      const observations = s.observations.slice()
      const [moved] = observations.splice(from, 1)
      observations.splice(to, 0, moved)
      return withSession(state, { ...s, observations })
    }

    case 'setObservationNote': {
      if (action.index < 0 || action.index >= s.observations.length) return state
      const observations = s.observations.slice()
      observations[action.index] = { ...observations[action.index], note: action.note }
      return withSession(state, { ...s, observations })
    }

    case 'setNotes':
      return withSession(state, { ...s, notes: action.notes })

    case 'setPatientRef':
      return withSession(state, { ...s, patientRef: action.ref })

    case 'setPatient':
      return { ...state, patient: action.patient }

    case 'setCalibration':
      return { ...state, calibration: action.calibration }

    case 'startProtocol':
      return { ...state, protocolRun: newProtocolRun(action.protocol) }

    case 'advanceProtocol':
      return state.protocolRun
        ? { ...state, protocolRun: advanceRun(state.protocolRun) }
        : state

    case 'stopProtocol':
      return { ...state, protocolRun: null }

    /* Reset clears the session + any running protocol. The active patient and
       calibration survive — they belong to the consult, not to one session
       recording, and the doctor re-picks/re-calibrates explicitly. */
    case 'reset':
      return { ...state, session: initialSession, protocolRun: null }

    default:
      return state
  }
}

const SessionContext = createContext<SessionApiV2 | null>(null)

export function SessionProvider({ children }: { children: ReactNode }): React.ReactElement {
  const [store, dispatch] = useReducer(sessionReducer, initialStoreState)

  const api = useMemo<SessionApiV2>(
    () => ({
      state: store.session,
      start: () => dispatch({ type: 'start' }),
      end: () => dispatch({ type: 'end' }),
      pause: () => dispatch({ type: 'pause' }),
      resume: () => dispatch({ type: 'resume' }),
      logObservation: (obs) => dispatch({ type: 'logObservation', obs }),
      editObservation: (index, patch) => dispatch({ type: 'editObservation', index, patch }),
      setNotes: (notes) => dispatch({ type: 'setNotes', notes }),
      setPatientRef: (ref) => dispatch({ type: 'setPatientRef', ref }),
      reset: () => dispatch({ type: 'reset' }),

      /* ---- V2: explicit multi-capture workflow ---- */
      appendObservation: (obs) => dispatch({ type: 'appendObservation', obs }),
      deleteObservation: (index) => dispatch({ type: 'deleteObservation', index }),
      reorderObservation: (from, to) => dispatch({ type: 'reorderObservation', from, to }),
      setObservationNote: (index, note) =>
        dispatch({ type: 'setObservationNote', index, note }),

      patient: store.patient,
      setPatient: (patient) => dispatch({ type: 'setPatient', patient }),

      calibration: store.calibration,
      setCalibration: (calibration) => dispatch({ type: 'setCalibration', calibration }),

      protocolRun: store.protocolRun,
      startProtocol: (protocol) => dispatch({ type: 'startProtocol', protocol }),
      advanceProtocol: () => dispatch({ type: 'advanceProtocol' }),
      stopProtocol: () => dispatch({ type: 'stopProtocol' })
    }),
    [store]
  )

  return React.createElement(SessionContext.Provider, { value: api }, children)
}

export function useSession(): SessionApiV2 {
  const ctx = useContext(SessionContext)
  if (ctx == null) {
    throw new Error('useSession must be used within a <SessionProvider>')
  }
  return ctx
}
