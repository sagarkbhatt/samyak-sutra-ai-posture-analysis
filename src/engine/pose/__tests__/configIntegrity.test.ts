/* Config integrity: every cross-reference in the V2 config JSON resolves —
   measure/scan names against the engine registry, compensation rule ids,
   protocol steps and normative coverage. Catches catalogue edits that would
   silently break the capture loop. */
import { describe, it, expect } from 'vitest'
import {
  COMPENSATION_RULES,
  MOVEMENTS,
  NORMATIVE,
  PROTOCOLS,
  compensationsFor,
  findNormative
} from '../../../shared/config/config'
import { getMeasure, getScan } from '../measures'

const movementIds = new Set(MOVEMENTS.map((m) => m.id))
const ruleIds = new Set(COMPENSATION_RULES.map((r) => r.id))

describe('movements.json', () => {
  it('contains the full V2 catalogue (34 movements)', () => {
    expect(MOVEMENTS.length).toBe(34)
    expect(new Set(movementIds).size).toBe(MOVEMENTS.length) // unique ids
  })

  it('covers every plan region with the planned counts', () => {
    const byRegion = (region: string): number => MOVEMENTS.filter((m) => m.region === region).length
    expect(byRegion('neck')).toBe(4)
    expect(byRegion('shoulder')).toBe(6)
    expect(byRegion('elbow')).toBe(3) // elbow + 2 wrist movements
    expect(byRegion('trunk')).toBe(4)
    expect(byRegion('hip')).toBe(8) // 5 ROM + 3 functional
    expect(byRegion('knee')).toBe(3) // 1 ROM + 2 functional
    expect(byRegion('ankle')).toBe(2)
    expect(byRegion('posture')).toBe(4)
  })

  it('every named measure resolves via getMeasure / getScan', () => {
    for (const m of MOVEMENTS) {
      if (m.measure == null) continue
      if (m.metrics != null && m.metrics.length > 0) {
        expect(getScan(m.measure), `${m.id} → scan "${m.measure}"`).toBeDefined()
      } else {
        expect(getMeasure(m.measure), `${m.id} → measure "${m.measure}"`).toBeDefined()
      }
    }
  })

  it('movements without a named measure define a usable joint triple', () => {
    for (const m of MOVEMENTS) {
      if (m.measure != null) continue
      expect(Object.keys(m.joints).length, `${m.id} needs joints`).toBeGreaterThan(0)
    }
  })

  it('every compensations reference points at an existing rule', () => {
    for (const m of MOVEMENTS) {
      for (const ref of m.compensations ?? []) {
        expect(ruleIds.has(ref), `${m.id} → rule "${ref}"`).toBe(true)
      }
    }
  })

  it('every movement has an instruction and a sane targetRom', () => {
    for (const m of MOVEMENTS) {
      expect(m.instruction.length, `${m.id} instruction`).toBeGreaterThan(20)
      expect(m.targetRom[1], `${m.id} targetRom`).toBeGreaterThanOrEqual(m.targetRom[0])
    }
  })
})

describe('normative.json', () => {
  it('every movement has at least one normative row', () => {
    for (const m of MOVEMENTS) {
      const rows = NORMATIVE.filter((n) => n.movementId === m.id)
      expect(rows.length, `${m.id} normative rows`).toBeGreaterThan(0)
    }
  })

  it('every normative row targets an existing movement', () => {
    for (const n of NORMATIVE) {
      expect(movementIds.has(n.movementId), `normative → "${n.movementId}"`).toBe(true)
    }
  })

  it('findNormative resolves an "any" band for any demographics', () => {
    for (const m of MOVEMENTS) {
      expect(findNormative(m.id, null, null), `${m.id} any-band`).toBeDefined()
      expect(findNormative(m.id, 40, 'male'), `${m.id} adult band`).toBeDefined()
    }
  })

  it('prefers the narrower 65+ band for elderly patients', () => {
    const band = findNormative('neck_flexion_extension', 70, null)
    expect(band).toBeDefined()
    expect(band!.rom).toEqual([0, 50])
  })
})

describe('compensations.json', () => {
  it('every rule targets existing movements and back-references them', () => {
    for (const r of COMPENSATION_RULES) {
      expect(r.movementIds.length).toBeGreaterThan(0)
      for (const id of r.movementIds) {
        expect(movementIds.has(id), `rule ${r.id} → "${id}"`).toBe(true)
      }
      expect(r.thresholdDeg).toBeGreaterThan(0)
    }
    // compensationsFor works off the rules' movementIds.
    expect(compensationsFor('shoulder_abduction').map((r) => r.id)).toContain(
      'trunk_lean_during_abduction'
    )
  })
})

describe('protocols.json', () => {
  it('defines the five plan batteries', () => {
    const ids = PROTOCOLS.map((p) => p.id)
    for (const expected of [
      'cervical_screen',
      'shoulder_workup',
      'lower_limb_rom',
      'posture_screen',
      'functional_screen'
    ]) {
      expect(ids).toContain(expected)
    }
  })

  it('every protocol step targets an existing movement', () => {
    for (const p of PROTOCOLS) {
      expect(p.steps.length).toBeGreaterThan(0)
      for (const step of p.steps) {
        expect(movementIds.has(step.movementId), `${p.id} → "${step.movementId}"`).toBe(true)
      }
    }
  })
})
