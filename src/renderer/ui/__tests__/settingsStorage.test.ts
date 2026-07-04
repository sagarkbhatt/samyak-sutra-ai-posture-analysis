import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../shared/types'
import { clearSettings, loadSettings, mergeSettings, saveSettings } from '../settingsStorage'

/** Minimal in-memory Storage stand-in for the node test environment. */
function memStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, String(v))
  }
}

describe('mergeSettings', () => {
  it('returns a complete copy of the base when the patch is empty/invalid', () => {
    for (const patch of [null, undefined, 42, 'nope', []]) {
      const merged = mergeSettings(DEFAULT_SETTINGS, patch)
      expect(merged).toEqual(DEFAULT_SETTINGS)
      expect(merged).not.toBe(DEFAULT_SETTINGS)
      expect(merged.oneEuro).not.toBe(DEFAULT_SETTINGS.oneEuro)
    }
  })

  it('applies a partial top-level patch and keeps defaults for missing keys', () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { captureWindowMs: 4000 })
    expect(merged.captureWindowMs).toBe(4000)
    expect(merged.captureCountdownMs).toBe(DEFAULT_SETTINGS.captureCountdownMs)
    expect(merged.requireCalibration).toBe(DEFAULT_SETTINGS.requireCalibration)
  })

  it('deep-merges partial oneEuro params', () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { oneEuro: { beta: 0.02 } })
    expect(merged.oneEuro.beta).toBe(0.02)
    expect(merged.oneEuro.minCutoff).toBe(DEFAULT_SETTINGS.oneEuro.minCutoff)
    expect(merged.oneEuro.dCutoff).toBe(DEFAULT_SETTINGS.oneEuro.dCutoff)
  })

  it('rejects wrongly-typed values and unknown keys', () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, {
      captureMinSamples: 'lots',
      pauseVelocityDegS: NaN,
      requireCalibration: 'yes',
      oneEuro: { minCutoff: null },
      bogusKey: 123
    })
    expect(merged).toEqual(DEFAULT_SETTINGS)
    expect('bogusKey' in merged).toBe(false)
  })

  it('accepts boolean requireCalibration', () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { requireCalibration: false }).requireCalibration).toBe(
      false
    )
  })
})

describe('loadSettings / saveSettings (localStorage-backed)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memStorage())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns defaults when nothing is stored', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('round-trips a saved patch and merges defaults for missing keys', () => {
    const saved = saveSettings({ captureCountdownMs: 5000, oneEuro: { minCutoff: 0.5, beta: 0.01, dCutoff: 1.2 } })
    expect(saved.captureCountdownMs).toBe(5000)

    const loaded = loadSettings()
    expect(loaded.captureCountdownMs).toBe(5000)
    expect(loaded.oneEuro.minCutoff).toBe(0.5)
    // Untouched keys keep their defaults.
    expect(loaded.captureWindowMs).toBe(DEFAULT_SETTINGS.captureWindowMs)
    expect(loaded.requireCalibration).toBe(DEFAULT_SETTINGS.requireCalibration)
  })

  it('accumulates successive patches', () => {
    saveSettings({ captureMinSamples: 20 })
    saveSettings({ pauseVelocityDegS: 8 })
    const loaded = loadSettings()
    expect(loaded.captureMinSamples).toBe(20)
    expect(loaded.pauseVelocityDegS).toBe(8)
  })

  it('survives corrupted stored JSON by falling back to defaults', () => {
    localStorage.setItem('samyak.appSettings.v1', '{not json')
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('drops stored keys that no longer type-check', () => {
    localStorage.setItem(
      'samyak.appSettings.v1',
      JSON.stringify({ captureWindowMs: 'oops', captureMinSamples: 25 })
    )
    const loaded = loadSettings()
    expect(loaded.captureWindowMs).toBe(DEFAULT_SETTINGS.captureWindowMs)
    expect(loaded.captureMinSamples).toBe(25)
  })

  it('clearSettings removes persistence and returns defaults', () => {
    saveSettings({ captureMinSamples: 30 })
    expect(clearSettings()).toEqual(DEFAULT_SETTINGS)
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })
})

describe('loadSettings without any localStorage (node)', () => {
  it('returns defaults instead of throwing', () => {
    expect(typeof localStorage).toBe('undefined')
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
    expect(saveSettings({ captureMinSamples: 15 }).captureMinSamples).toBe(15)
  })
})
