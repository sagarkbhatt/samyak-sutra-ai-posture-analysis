/* ============================================================
   Config loader + runtime validation + typed getters.
   Wraps the externalised D2 (movements) and D3 (thresholds) JSON.
   ============================================================ */
import type {
  CompensationRule,
  MovementDef,
  NormativeEntry,
  Protocol,
  Region,
  Sex,
  Thresholds
} from '../types'
import movementsRaw from './movements.json'
import thresholdsRaw from './thresholds.json'
import normativeRaw from './normative.json'
import protocolsRaw from './protocols.json'
import compensationsRaw from './compensations.json'

function validateMovement(m: unknown, i: number): MovementDef {
  const d = m as Record<string, unknown>
  const required = ['id', 'region', 'label', 'plane', 'requiredView', 'kind', 'targetRom', 'reliability', 'joints']
  for (const key of required) {
    if (d[key] == null) throw new Error(`movements.json[${i}] missing "${key}"`)
  }
  if (!Array.isArray(d.targetRom) || (d.targetRom as unknown[]).length !== 2) {
    throw new Error(`movements.json[${i}] targetRom must be [min,max]`)
  }
  return d as unknown as MovementDef
}

export const MOVEMENTS: MovementDef[] = (movementsRaw.movements as unknown[]).map(validateMovement)

export const THRESHOLDS: Thresholds = (() => {
  const t = thresholdsRaw as unknown as Record<string, number>
  const keys: (keyof Thresholds)[] = [
    'cvaForwardHeadDeg',
    'shoulderLevelDeg',
    'lateralNeckTiltDeg',
    'pelvicTiltDeg',
    'minVisibility',
    'viewToleranceDeg'
  ]
  for (const k of keys) {
    if (typeof t[k] !== 'number') throw new Error(`thresholds.json missing numeric "${k}"`)
  }
  return t as unknown as Thresholds
})()

/** Ordered list of regions that actually have movements. */
export const REGIONS: Region[] = Array.from(new Set(MOVEMENTS.map((m) => m.region)))

export const movementsByRegion = (region: Region): MovementDef[] =>
  MOVEMENTS.filter((m) => m.region === region)

export const getMovement = (id: string): MovementDef | undefined =>
  MOVEMENTS.find((m) => m.id === id)

/** Human-readable region labels for the UI. */
export const REGION_LABELS: Record<Region, string> = {
  neck: 'Neck',
  shoulder: 'Shoulder',
  elbow: 'Elbow',
  trunk: 'Trunk',
  hip: 'Hip',
  knee: 'Knee',
  ankle: 'Ankle',
  posture: 'Posture'
}

/* ============================================================
   V2 config — normative bands, protocols, compensation rules.
   ============================================================ */

function requireKeys(obj: Record<string, unknown>, keys: string[], where: string): void {
  for (const k of keys) {
    if (obj[k] == null) throw new Error(`${where} missing "${k}"`)
  }
}

export const NORMATIVE: NormativeEntry[] = (normativeRaw.entries as unknown[]).map((e, i) => {
  const d = e as Record<string, unknown>
  requireKeys(d, ['movementId', 'sex', 'ageMin', 'ageMax', 'rom'], `normative.json[${i}]`)
  if (!Array.isArray(d.rom) || (d.rom as unknown[]).length !== 2) {
    throw new Error(`normative.json[${i}] rom must be [min,max]`)
  }
  return d as unknown as NormativeEntry
})

export const PROTOCOLS: Protocol[] = (protocolsRaw.protocols as unknown[]).map((p, i) => {
  const d = p as Record<string, unknown>
  requireKeys(d, ['id', 'label', 'steps'], `protocols.json[${i}]`)
  if (!Array.isArray(d.steps) || (d.steps as unknown[]).length === 0) {
    throw new Error(`protocols.json[${i}] steps must be a non-empty array`)
  }
  return d as unknown as Protocol
})

export const COMPENSATION_RULES: CompensationRule[] = (compensationsRaw.rules as unknown[]).map(
  (r, i) => {
    const d = r as Record<string, unknown>
    requireKeys(d, ['id', 'movementIds', 'label', 'metric', 'thresholdDeg'], `compensations.json[${i}]`)
    return d as unknown as CompensationRule
  }
)

/** Compensation rules applying to a movement (explicit list ∪ rule targets). */
export const compensationsFor = (movementId: string): CompensationRule[] =>
  COMPENSATION_RULES.filter((r) => r.movementIds.includes(movementId))

/**
 * Most-specific normative band for movement+demographics: exact sex beats
 * 'any'; narrower age band beats wider. Falls back to the movement's
 * targetRom when no entry matches.
 */
export function findNormative(
  movementId: string,
  age: number | null,
  sex: Sex | null
): NormativeEntry | undefined {
  const candidates = NORMATIVE.filter(
    (n) =>
      n.movementId === movementId &&
      (age == null || (age >= n.ageMin && age <= n.ageMax)) &&
      (n.sex === 'any' || (sex != null && n.sex === sex))
  )
  if (candidates.length === 0) return undefined
  return candidates.sort(
    (a, b) =>
      (a.sex === 'any' ? 1 : 0) - (b.sex === 'any' ? 1 : 0) ||
      a.ageMax - a.ageMin - (b.ageMax - b.ageMin)
  )[0]
}

export const getProtocol = (id: string): Protocol | undefined =>
  PROTOCOLS.find((p) => p.id === id)
