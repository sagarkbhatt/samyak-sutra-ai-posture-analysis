/* ============================================================
   Summary generation + export (§8.9, §11).
   Pure functions: buildSummaryDoc / formatSummaryText / summaryToJSON,
   plus clipboard + JSON download helpers. Field names are the
   Zoho-ready contract (§11.2) and MUST NOT be renamed.
   ============================================================ */
import type { Observation, SessionState, SummaryDoc } from '../../shared/types'
import { REGION_LABELS } from '../../shared/config/config'

/** Local YYYY-MM-DD for a timestamp (session start), falling back to now. */
function toSessionDate(startedAt: number | null): string {
  const d = new Date(startedAt ?? Date.now())
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** "flexion" -> "Flexion", "forward head" -> "Forward head" (§11.1 casing). */
function titleCase(text: string): string {
  if (!text) return text
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Human label for a side prefix, e.g. "Right knee", "Left shoulder", "Posture". */
function regionSideLabel(obs: Observation): string {
  const region = REGION_LABELS[obs.region] ?? obs.region
  if (obs.side === 'left' || obs.side === 'right') {
    return `${titleCase(obs.side)} ${region.toLowerCase()}`
  }
  return region
}

/** Build the Zoho-ready summary document (§11.2). */
export function buildSummaryDoc(state: SessionState): SummaryDoc {
  return {
    session_date: toSessionDate(state.startedAt),
    patient_ref: state.patientRef,
    duration_min: state.durationMin,
    observations: state.observations,
    doctor_notes: state.notes
  }
}

/** One "Observations" bullet line for a ROM movement. */
function formatRomLine(obs: Observation): string {
  const head = `${regionSideLabel(obs)} — ${titleCase(obs.movement)} (${obs.plane}/${obs.view_used})`
  const repsPart = obs.reps > 0 ? `${obs.reps} reps, ` : ''
  const rom = `ROM ${obs.rom_min} to ${obs.rom_max} deg (excursion ${obs.excursion})`
  const target = `Target ${obs.target_rom[0]} to ${obs.target_rom[1]}`
  return `- ${head}: ${repsPart}${rom}. ${target}.`
}

/** One "Observations" bullet line for a static posture reading (§11.1). */
function formatPostureLine(obs: Observation): string {
  const region = REGION_LABELS[obs.region] ?? obs.region
  const value = obs.posture_value ?? obs.rom_max
  return `- ${region} — ${titleCase(obs.movement)} (${obs.view_used}): ${value} deg.`
}

/** The exact §11.1 human-readable, copy-paste layout. */
export function formatSummaryText(state: SessionState): string {
  const doc = buildSummaryDoc(state)
  const lines: string[] = []

  lines.push(`Session: ${doc.session_date}  |  Duration: ${doc.duration_min} min`)
  lines.push(`Patient: ${doc.patient_ref || '[ref]'}`)
  lines.push('')
  lines.push('Observations')
  if (doc.observations.length === 0) {
    lines.push('- (none logged)')
  } else {
    for (const obs of doc.observations) {
      lines.push(obs.region === 'posture' ? formatPostureLine(obs) : formatRomLine(obs))
    }
  }
  lines.push('')
  lines.push("Doctor's notes / assessment")
  lines.push(doc.doctor_notes || '[free text typed by doctor]')

  return lines.join('\n')
}

/** Pretty-printed JSON matching the §11.2 shape exactly. */
export function summaryToJSON(state: SessionState): string {
  return JSON.stringify(buildSummaryDoc(state), null, 2)
}

/** Copy text to the clipboard (renderer). Resolves false on failure. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** Trigger a browser download of a JSON string as `filename`. */
export function downloadJSON(json: string, filename: string): void {
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
