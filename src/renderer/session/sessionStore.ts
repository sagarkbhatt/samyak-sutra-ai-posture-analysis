/* ============================================================
   Session lifecycle store (§8.1) — React context + reducer
   implementing SessionApi (ui-contracts). In-memory ONLY: nothing
   is persisted to disk (privacy, §6).
   ============================================================ */
import React, {
  createContext,
  useContext,
  useMemo,
  useReducer,
  type ReactNode
} from 'react'
import type { Observation, SessionState } from '../../shared/types'
import type { SessionApi } from '../../shared/ui-contracts'

const initialState: SessionState = {
  status: 'idle',
  startedAt: null,
  durationMin: 0,
  observations: [],
  notes: '',
  patientRef: ''
}

type Action =
  | { type: 'start' }
  | { type: 'end' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'logObservation'; obs: Observation }
  | { type: 'editObservation'; index: number; patch: Partial<Observation> }
  | { type: 'setNotes'; notes: string }
  | { type: 'setPatientRef'; ref: string }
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

export function sessionReducer(state: SessionState, action: Action): SessionState {
  switch (action.type) {
    case 'start':
      return {
        ...state,
        status: 'running',
        startedAt: Date.now(),
        durationMin: 0,
        observations: []
      }

    case 'end':
      return {
        ...state,
        status: 'ended',
        durationMin: computeDurationMin(state.startedAt)
      }

    case 'pause':
      return state.status === 'running' ? { ...state, status: 'paused' } : state

    case 'resume':
      return state.status === 'paused' ? { ...state, status: 'running' } : state

    case 'logObservation': {
      const idx = state.observations.findIndex((o) => sameObservation(o, action.obs))
      if (idx >= 0) {
        const observations = state.observations.slice()
        observations[idx] = action.obs
        return { ...state, observations }
      }
      return { ...state, observations: [...state.observations, action.obs] }
    }

    case 'editObservation': {
      if (action.index < 0 || action.index >= state.observations.length) return state
      const observations = state.observations.slice()
      observations[action.index] = { ...observations[action.index], ...action.patch }
      return { ...state, observations }
    }

    case 'setNotes':
      return { ...state, notes: action.notes }

    case 'setPatientRef':
      return { ...state, patientRef: action.ref }

    case 'reset':
      return { ...initialState }

    default:
      return state
  }
}

const SessionContext = createContext<SessionApi | null>(null)

export function SessionProvider({ children }: { children: ReactNode }): React.ReactElement {
  const [state, dispatch] = useReducer(sessionReducer, initialState)

  const api = useMemo<SessionApi>(
    () => ({
      state,
      start: () => dispatch({ type: 'start' }),
      end: () => dispatch({ type: 'end' }),
      pause: () => dispatch({ type: 'pause' }),
      resume: () => dispatch({ type: 'resume' }),
      logObservation: (obs) => dispatch({ type: 'logObservation', obs }),
      editObservation: (index, patch) => dispatch({ type: 'editObservation', index, patch }),
      setNotes: (notes) => dispatch({ type: 'setNotes', notes }),
      setPatientRef: (ref) => dispatch({ type: 'setPatientRef', ref }),
      reset: () => dispatch({ type: 'reset' })
    }),
    [state]
  )

  return React.createElement(SessionContext.Provider, { value: api }, children)
}

export function useSession(): SessionApi {
  const ctx = useContext(SessionContext)
  if (ctx == null) {
    throw new Error('useSession must be used within a <SessionProvider>')
  }
  return ctx
}
