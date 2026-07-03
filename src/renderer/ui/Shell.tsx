/* Shell — slim header (logo + app name + status chips) and the
   panel/stage layout frame. Presentational; App composes children. */
import type { ReactNode } from 'react'
import type { PermissionStatus } from '@shared/types'
import logo from '../assets/logo.png'
import './Shell.css'

type LiveState = 'off' | 'live' | 'warn'

export interface ShellProps {
  permission: PermissionStatus
  /** Whether a MediaStream is currently mounted in the stage. */
  live: LiveState
  liveLabel: string
  /** Left control panel content. */
  panel?: ReactNode
  /** Central stage content (video + overlay). */
  stage: ReactNode
}

function permissionChip(status: PermissionStatus): { cls: string; label: string } {
  switch (status) {
    case 'granted':
      return { cls: 'chip chip-high', label: 'Screen access on' }
    case 'denied':
    case 'restricted':
      return { cls: 'chip chip-low', label: 'Screen access blocked' }
    case 'not-determined':
      return { cls: 'chip chip-medium', label: 'Screen access pending' }
    default:
      return { cls: 'chip chip-muted', label: 'Screen access unknown' }
  }
}

export function Shell({ permission, live, liveLabel, panel, stage }: ShellProps): JSX.Element {
  const perm = permissionChip(permission)
  return (
    <div className="shell">
      <header className="shell-header">
        <div className="shell-brand">
          <img className="shell-logo" src={logo} alt="Samyak Sutra" />
          <div className="shell-title">
            <span className="shell-title-name">Samyak Sutra</span>
            <span className="shell-title-sub">AI Posture Analysis</span>
          </div>
        </div>
        <div className="shell-header-status">
          <span className="chip chip-muted" aria-live="polite">
            <span className={`status-dot is-${live}`} aria-hidden />
            {liveLabel}
          </span>
          <span className={perm.cls}>{perm.label}</span>
        </div>
      </header>

      <div className={`shell-body${panel ? '' : ' no-panel'}`}>
        {panel && <aside className="shell-panel">{panel}</aside>}
        <main className="shell-stage">{stage}</main>
      </div>
    </div>
  )
}
