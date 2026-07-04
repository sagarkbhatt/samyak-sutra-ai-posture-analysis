/* ============================================================
   Settings persistence (Part E) — localStorage-backed AppSettings.
   loadSettings() always returns a COMPLETE AppSettings: whatever is
   stored is merged over DEFAULT_SETTINGS key-by-key with type checks,
   so new keys added in later versions pick up their defaults and
   corrupted values never leak into the app. App integration owns
   calling these; SettingsPanel itself is pure/presentational.
   ============================================================ */
import type { AppSettings, OneEuroParams } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/types'

const STORAGE_KEY = 'samyak.appSettings.v1'

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function mergeOneEuro(base: OneEuroParams, patch: unknown): OneEuroParams {
  if (patch == null || typeof patch !== 'object') return { ...base }
  const p = patch as Record<string, unknown>
  return {
    minCutoff: isFiniteNumber(p.minCutoff) ? p.minCutoff : base.minCutoff,
    beta: isFiniteNumber(p.beta) ? p.beta : base.beta,
    dCutoff: isFiniteNumber(p.dCutoff) ? p.dCutoff : base.dCutoff
  }
}

/**
 * Merge a possibly-partial / possibly-invalid settings object over a complete
 * base. Unknown keys are dropped; wrongly-typed values fall back to the base.
 * Exported for App integration and unit tests.
 */
export function mergeSettings(base: AppSettings, patch: unknown): AppSettings {
  const merged: AppSettings = { ...base, oneEuro: { ...base.oneEuro } }
  if (patch == null || typeof patch !== 'object') return merged
  const p = patch as Record<string, unknown>
  merged.oneEuro = mergeOneEuro(base.oneEuro, p.oneEuro)
  if (isFiniteNumber(p.captureCountdownMs)) merged.captureCountdownMs = p.captureCountdownMs
  if (isFiniteNumber(p.captureWindowMs)) merged.captureWindowMs = p.captureWindowMs
  if (isFiniteNumber(p.captureMinSamples)) merged.captureMinSamples = p.captureMinSamples
  if (isFiniteNumber(p.pauseVelocityDegS)) merged.pauseVelocityDegS = p.pauseVelocityDegS
  if (isFiniteNumber(p.segmentSanityTolerance)) {
    merged.segmentSanityTolerance = p.segmentSanityTolerance
  }
  if (typeof p.requireCalibration === 'boolean') merged.requireCalibration = p.requireCalibration
  return merged
}

/** localStorage, or null where it does not exist (unit tests / SSR). */
function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Read persisted settings, merged over DEFAULT_SETTINGS for missing keys. */
export function loadSettings(): AppSettings {
  const store = storage()
  if (!store) return mergeSettings(DEFAULT_SETTINGS, null)
  try {
    const raw = store.getItem(STORAGE_KEY)
    if (!raw) return mergeSettings(DEFAULT_SETTINGS, null)
    return mergeSettings(DEFAULT_SETTINGS, JSON.parse(raw))
  } catch {
    // Corrupted JSON → honest fallback to defaults.
    return mergeSettings(DEFAULT_SETTINGS, null)
  }
}

/** Apply a patch over the persisted settings and write back. Returns merged. */
export function saveSettings(patch: Partial<AppSettings>): AppSettings {
  const merged = mergeSettings(loadSettings(), patch)
  const store = storage()
  if (store) {
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(merged))
    } catch {
      // Quota / private-mode failures are non-fatal: settings stay in memory.
    }
  }
  return merged
}

/** Remove the persisted settings (reset-to-defaults). Returns the defaults. */
export function clearSettings(): AppSettings {
  const store = storage()
  if (store) {
    try {
      store.removeItem(STORAGE_KEY)
    } catch {
      /* non-fatal */
    }
  }
  return mergeSettings(DEFAULT_SETTINGS, null)
}
