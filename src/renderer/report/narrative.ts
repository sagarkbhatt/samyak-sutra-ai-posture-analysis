/* ============================================================
   Report narrative (Part E) — turns a session + patient (+ trends)
   into clinician-readable paragraphs: deficits vs norm, notable
   asymmetries, compensations, capture quality, cross-session
   trends. Pure functions; ReportView renders the output and the
   asymmetry-pair helper feeds its pairs table too.
   ============================================================ */
import type {
  Observation,
  PatientRecord,
  Region,
  SessionState,
  TrendPoint
} from '@shared/types'

/** Below this % of the normative/target range a movement reads as deficient. */
const DEFICIT_PCT = 90
/** At/above this L-vs-R difference an asymmetry is "notable". */
const ASYMMETRY_PCT = 10
/** Below this aggregate capture confidence a reading is flagged. */
const LOW_CONFIDENCE = 0.5

export interface AsymmetryPair {
  movement: string
  region: Region
  left: Observation
  right: Observation
  /** |L−R| as a % of the larger excursion. */
  asymmetryPct: number
  weakerSide: 'left' | 'right' | null
}

/**
 * % of the normative range achieved. Prefers the analytics-computed
 * normative_pct; falls back to excursion vs the movement's target max.
 */
export function normativePct(obs: Observation): number | null {
  if (obs.normative_pct != null) return obs.normative_pct
  const targetMax = obs.target_rom[1]
  if (targetMax <= 0 || obs.excursion <= 0) return null
  return (obs.excursion / targetMax) * 100
}

/** Degrees short of the normative/target max (null when not derivable). */
export function normativeDeficit(obs: Observation): number | null {
  if (obs.normative_deficit != null) return obs.normative_deficit
  const targetMax = obs.target_rom[1]
  if (targetMax <= 0 || obs.excursion <= 0) return null
  return Math.max(0, targetMax - obs.excursion)
}

/**
 * Pair left/right observations of the same movement (latest capture per
 * side wins) and compute the bilateral asymmetry index.
 */
export function computeAsymmetryPairs(observations: Observation[]): AsymmetryPair[] {
  const bySide = new Map<string, { left?: Observation; right?: Observation; region: Region }>()
  for (const obs of observations) {
    if (obs.side !== 'left' && obs.side !== 'right') continue
    const entry = bySide.get(obs.movement) ?? { region: obs.region }
    entry[obs.side] = obs // later captures replace earlier ones
    bySide.set(obs.movement, entry)
  }
  const pairs: AsymmetryPair[] = []
  for (const [movement, entry] of bySide) {
    const { left, right, region } = entry
    if (!left || !right) continue
    const larger = Math.max(left.excursion, right.excursion)
    const explicit = left.asymmetry_pct ?? right.asymmetry_pct
    const asymmetryPct =
      explicit != null
        ? Math.abs(explicit)
        : larger > 0
          ? (Math.abs(left.excursion - right.excursion) / larger) * 100
          : 0
    const weakerSide =
      left.excursion === right.excursion ? null : left.excursion < right.excursion ? 'left' : 'right'
    pairs.push({ movement, region, left, right, asymmetryPct, weakerSide })
  }
  return pairs.sort((a, b) => b.asymmetryPct - a.asymmetryPct)
}

/* ---------- sentence helpers ---------- */

function deg(n: number): string {
  return `${Math.round(n)}°`
}

function sideLabel(obs: Observation): string {
  if (obs.side === 'left') return 'Left '
  if (obs.side === 'right') return 'Right '
  if (obs.side === 'bilateral') return 'Bilateral '
  return ''
}

function humaniseFlag(flag: string): string {
  return flag.replace(/[_-]+/g, ' ').trim()
}

function listJoin(items: string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

function describePatient(session: SessionState, patient: PatientRecord | null): string {
  if (!patient) {
    const ref = session.patientRef.trim()
    return ref ? `patient ${ref}` : 'an unidentified patient'
  }
  const who = patient.name?.trim() || patient.ref
  const demo: string[] = []
  if (patient.age != null) demo.push(`${patient.age} y`)
  if (patient.sex != null) demo.push(patient.sex)
  return demo.length > 0 ? `${who} (${demo.join(', ')})` : who
}

/* ---------- the narrative ---------- */

/**
 * Clinician-readable paragraphs for the report. `trends` (per movement
 * label, chronological) is optional — App passes ReportViewProps.trends.
 */
export function generateNarrative(
  session: SessionState,
  patient: PatientRecord | null,
  trends?: Record<string, TrendPoint[]>
): string[] {
  const paragraphs: string[] = []
  const observations = session.observations

  // Intro / session framing.
  const regions = new Set(observations.map((o) => o.region))
  const date = session.startedAt ? new Date(session.startedAt).toISOString().slice(0, 10) : null
  paragraphs.push(
    `Assessment of ${describePatient(session, patient)}${date ? ` on ${date}` : ''}: ` +
      `${observations.length} observation${observations.length === 1 ? '' : 's'} across ` +
      `${regions.size} region${regions.size === 1 ? '' : 's'} in ${session.durationMin} min.`
  )
  if (observations.length === 0) {
    paragraphs.push('No movements were captured this session.')
    return paragraphs
  }

  // Deficits vs normative / target range.
  const deficits = observations
    .map((obs) => ({ obs, pct: normativePct(obs), deficit: normativeDeficit(obs) }))
    .filter((d): d is { obs: Observation; pct: number; deficit: number | null } =>
      d.pct != null && d.pct < DEFICIT_PCT
    )
    .sort((a, b) => a.pct - b.pct)
  if (deficits.length > 0) {
    const sentences = deficits.map(({ obs, pct, deficit }) => {
      const base =
        obs.posture_value != null && obs.excursion <= 0
          ? `${sideLabel(obs)}${obs.movement} measured ${deg(obs.posture_value)}`
          : `${sideLabel(obs)}${obs.movement} reached ${deg(obs.excursion)} of excursion`
      const norm = ` — ${Math.round(pct)}% of the expected range` +
        `${deficit != null && deficit > 0 ? ` (${deg(deficit)} deficit)` : ''}.`
      return base + norm
    })
    paragraphs.push(`Range-of-motion deficits: ${sentences.join(' ')}`)
  } else {
    paragraphs.push(
      `All measured movements reached at least ${DEFICIT_PCT}% of their expected range.`
    )
  }

  // Notable bilateral asymmetries.
  const asymmetries = computeAsymmetryPairs(observations).filter(
    (p) => p.asymmetryPct >= ASYMMETRY_PCT
  )
  if (asymmetries.length > 0) {
    const sentences = asymmetries.map(
      (p) =>
        `${p.movement} differs by ${Math.round(p.asymmetryPct)}% between sides ` +
        `(left ${deg(p.left.excursion)}, right ${deg(p.right.excursion)}` +
        `${p.weakerSide ? `; weaker side ${p.weakerSide}` : ''}).`
    )
    paragraphs.push(`Notable left/right asymmetry: ${sentences.join(' ')}`)
  }

  // Compensation patterns.
  const compensations = new Map<string, Set<string>>()
  for (const obs of observations) {
    for (const flag of obs.compensation_flags ?? []) {
      const key = humaniseFlag(flag)
      if (!compensations.has(key)) compensations.set(key, new Set())
      compensations.get(key)?.add(`${sideLabel(obs)}${obs.movement}`.trim())
    }
  }
  if (compensations.size > 0) {
    const parts = Array.from(compensations.entries()).map(
      ([flag, movements]) => `${flag} (during ${listJoin(Array.from(movements))})`
    )
    paragraphs.push(`Compensatory patterns observed: ${listJoin(parts)}.`)
  }

  // Capture quality caveats.
  const lowConfidence = observations.filter(
    (o) => o.confidence != null && o.confidence < LOW_CONFIDENCE
  )
  const gated = observations.filter((o) => o.quality_flags.length > 0)
  if (lowConfidence.length > 0 || gated.length > 0) {
    const bits: string[] = []
    if (lowConfidence.length > 0) {
      bits.push(
        `${lowConfidence.length} capture${lowConfidence.length === 1 ? '' : 's'} had low ` +
          `confidence (${listJoin(lowConfidence.map((o) => `${sideLabel(o)}${o.movement}`.trim()))})`
      )
    }
    if (gated.length > 0) {
      bits.push(
        `${gated.length} carried quality flags (${listJoin(
          gated.map((o) => `${sideLabel(o)}${o.movement}`.trim())
        )})`
      )
    }
    paragraphs.push(`Interpret with care: ${bits.join('; ')}.`)
  }

  // Cross-session trends.
  if (trends) {
    const sentences: string[] = []
    for (const [label, points] of Object.entries(trends)) {
      if (points.length < 2) continue
      const sorted = [...points].sort((a, b) => a.started_at - b.started_at)
      const first = sorted[0].excursion
      const last = sorted[sorted.length - 1].excursion
      const delta = last - first
      const dir =
        delta > 0 ? `improved by ${deg(delta)}` : delta < 0 ? `declined by ${deg(-delta)}` : 'is unchanged'
      sentences.push(
        `${label} excursion ${dir} across ${sorted.length} sessions (${deg(first)} → ${deg(last)}).`
      )
    }
    if (sentences.length > 0) paragraphs.push(`Trend vs previous sessions: ${sentences.join(' ')}`)
  }

  return paragraphs
}
