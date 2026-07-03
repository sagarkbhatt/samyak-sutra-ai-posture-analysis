/* ============================================================
   Config loader + runtime validation + typed getters.
   Wraps the externalised D2 (movements) and D3 (thresholds) JSON.
   ============================================================ */
import type { MovementDef, Region, Thresholds } from '../types'
import movementsRaw from './movements.json'
import thresholdsRaw from './thresholds.json'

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
