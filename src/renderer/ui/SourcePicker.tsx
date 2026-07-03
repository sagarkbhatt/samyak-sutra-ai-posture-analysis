/* SourcePicker — grid of window.api.listSources() results.
   Selecting a card returns the CaptureSource to App (§8.2). */
import { useCallback, useEffect, useState } from 'react'
import type { CaptureSource } from '@shared/types'
import './SourcePicker.css'

export interface SourcePickerProps {
  onSelect: (source: CaptureSource) => void
  /** Currently selected source id, if the picker is re-opened. */
  selectedId?: string | null
}

export function SourcePicker({ onSelect, selectedId }: SourcePickerProps): JSX.Element {
  const [sources, setSources] = useState<CaptureSource[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const list = await window.api.listSources()
      setSources(list)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not list capture sources.')
      setSources([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return (
    <section className="source-picker" aria-label="Choose a capture source">
      <div className="source-picker-head">
        <div>
          <h2>Choose the video window</h2>
          <p>Pick the telehealth window or screen showing your patient. You’ll crop to just them next.</p>
        </div>
        <button className="btn btn-ghost" onClick={() => void refresh()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div className="source-empty" role="alert">
          {error}
        </div>
      )}

      {!error && !loading && sources.length === 0 && (
        <div className="source-empty">
          No windows or screens found. Open your video call window, then Refresh.
        </div>
      )}

      {sources.length > 0 && (
        <div className="source-grid" role="listbox" aria-label="Capture sources">
          {sources.map((s) => (
            <button
              key={s.id}
              role="option"
              aria-selected={selectedId === s.id}
              className={`source-card${selectedId === s.id ? ' is-selected' : ''}`}
              onClick={() => onSelect(s)}
            >
              <img className="source-thumb" src={s.thumbnailDataUrl} alt="" />
              <div className="source-meta">
                {s.appIcon && <img className="source-appicon" src={s.appIcon} alt="" />}
                <span className="source-name" title={s.name}>
                  {s.name}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
