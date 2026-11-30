'use client'

import { TXTINPWideButton } from '../textInputs'
import SidebarDropdownSection from '../misc/SidebarDropdownSection/SidebarDropdownSection'
import type { LiveMarker, LiveMarkerKind } from '@/hooks/useLiveMarkers'
import './StationPlatformEditor.css'

const KINDS: Array<{ id: LiveMarkerKind; label: string }> = [
  { id: 'station', label: 'Station' },
  { id: 'junction', label: 'Junction' },
  { id: 'signal', label: 'Signal' },
  { id: 'other', label: 'Other' },
]

export const KIND_COLOURS: Record<LiveMarkerKind, string> = {
  station: '#312783',
  junction: '#f08c00',
  signal: '#e03131',
  other: '#868e96',
}

export type AdminMapView = 'stations' | 'markers' | 'track'

/** Admin: switch the map between stations and live data markers, and edit one marker. */
export default function LiveMarkersPanel({
  view,
  onViewChange,
  loading,
  saving,
  message,
  count,
  kinds,
  kindCounts,
  onToggleKind,
  addMode,
  onAddModeChange,
  selected,
  onEdit,
  onSave,
  onRemove,
  onDiscard,
  gate,
  trackContent,
  via,
}: {
  view: AdminMapView
  onViewChange: (view: AdminMapView) => void
  loading: boolean
  saving: boolean
  message: string
  count: number
  /** Which kinds show on the map. */
  kinds: Record<LiveMarkerKind, boolean>
  kindCounts: Record<LiveMarkerKind, number>
  onToggleKind: (kind: LiveMarkerKind) => void
  addMode: boolean
  onAddModeChange: (on: boolean) => void
  selected: LiveMarker | null
  onEdit: (id: string, patch: Partial<LiveMarker>) => void
  onSave: () => void
  onRemove: () => void
  onDiscard: (id: string) => void
  /** The track editor's controls, shown when the view is Track. */
  trackContent?: React.ReactNode
  via: {
    drawing: boolean
    pointCount: number
    onDraw: () => void
    onFinish: () => void
    onCancel: () => void
    onClear: () => void
  }
  gate: {
    drawing: boolean
    pointCount: number
    onFinish: () => void
    onDraw: () => void
    onCancel: () => void
    onClear: () => void
  }
}) {

  const sourceLabel =
    selected?.source === 'imported' ? 'Imported' : selected?.source === 'override' ? 'Moved' : 'Hand-placed'
  const canDraw = !(selected?.source === 'custom' && !(selected.isNew && Boolean(selected.tiploc)))

  return (
    <SidebarDropdownSection title="Admin map view" expanded onExpandedChange={() => {}}>
      <div className="lm">
        <div className="lm-seg" role="group" aria-label="Map view">
          <button type="button" aria-pressed={view === 'stations'} onClick={() => onViewChange('stations')}>Stations</button>
          <button type="button" aria-pressed={view === 'markers'} onClick={() => onViewChange('markers')}>Markers</button>
          <button type="button" aria-pressed={view === 'track'} onClick={() => onViewChange('track')}>Track</button>
        </div>

        {view === 'track' ? trackContent : null}

        {view === 'markers' ? (
          <>
            <div className="lm-row">
              <span className="lm-muted">{loading ? 'Loading…' : `${count} in view`}</span>
              <button
                type="button"
                className={addMode ? 'lm-btn lm-btn--on' : 'lm-btn'}
                aria-pressed={addMode}
                onClick={() => onAddModeChange(!addMode)}
              >
                {addMode ? 'Click the map… (Esc)' : '+ Add marker'}
              </button>
            </div>

            <div className="lm-chips" role="group" aria-label="Marker types to show">
              {KINDS.map((kind) => (
                <button
                  key={kind.id}
                  type="button"
                  className="lm-chip"
                  aria-pressed={kinds[kind.id]}
                  onClick={() => onToggleKind(kind.id)}
                >
                  <span className="lm-chip__dot" style={{ backgroundColor: KIND_COLOURS[kind.id] }} aria-hidden />
                  {kind.label}s
                  <span className="lm-muted">{kindCounts[kind.id]}</span>
                </button>
              ))}
            </div>

            {selected ? (
              <div className="lm-card">
                <div className="lm-row">
                  <strong className="lm-title">{selected.isNew ? 'New marker' : selected.id}</strong>
                  <span className="lm-muted">
                    {sourceLabel}
                    {selected.changed ? <span className="lm-unsaved"> · unsaved</span> : null}
                  </span>
                </div>

                {selected.isNew ? (
                  <TXTINPWideButton
                    value={selected.tiploc ?? ''}
                    onChange={(value) => onEdit(selected.id, { tiploc: value })}
                    placeholder="TIPLOC (optional)"
                    ariaLabel="TIPLOC code"
                    maxLength={12}
                    uppercase
                  />
                ) : null}
                <TXTINPWideButton
                  value={selected.name}
                  onChange={(value) => onEdit(selected.id, { name: value })}
                  placeholder="Name"
                  ariaLabel="Marker name"
                  maxLength={80}
                />

                <div className="lm-seg lm-seg--small" role="group" aria-label="Marker type">
                  {KINDS.map((kind) => (
                    <button
                      key={kind.id}
                      type="button"
                      aria-pressed={selected.kind === kind.id}
                      onClick={() => onEdit(selected.id, { kind: kind.id })}
                    >
                      {kind.label}
                    </button>
                  ))}
                </div>

                <div className="lm-row">
                  <code className="lm-coords">{selected.lat.toFixed(6)}, {selected.lng.toFixed(6)}</code>
                </div>

                <div className="lm-row">
                  <span>Line across tracks</span>
                  {gate.drawing ? (
                    <span className="lm-inline">
                      <button type="button" className="lm-btn lm-btn--primary" onClick={gate.onFinish} disabled={gate.pointCount < 2}>Done</button>
                      <button type="button" className="lm-btn" onClick={gate.onCancel}>Cancel</button>
                    </span>
                  ) : (
                    <span className="lm-inline">
                      <button type="button" className="lm-btn" onClick={gate.onDraw} disabled={!canDraw}>
                        {selected.gate ? 'Redraw' : 'Draw'}
                      </button>
                      {selected.gate ? <button type="button" className="lm-btn" onClick={gate.onClear}>Clear</button> : null}
                    </span>
                  )}
                </div>
                {gate.drawing ? (
                  <span className="lm-muted">
                    Click along the line you want ({gate.pointCount} point{gate.pointCount === 1 ? '' : 's'}). Enter or Done finishes, Esc cancels.
                  </span>
                ) : null}

                <div className="lm-row">
                  <span>Trains run through</span>
                  {via.drawing ? (
                    <span className="lm-inline">
                      <button type="button" className="lm-btn lm-btn--primary" onClick={via.onFinish} disabled={via.pointCount < 1}>Done</button>
                      <button type="button" className="lm-btn" onClick={via.onCancel}>Cancel</button>
                    </span>
                  ) : (
                    <span className="lm-inline">
                      <button type="button" className="lm-btn" onClick={via.onDraw} disabled={!canDraw}>
                        {selected.via ? 'Redo' : 'Set points'}
                      </button>
                      {selected.via ? <button type="button" className="lm-btn" onClick={via.onClear}>Clear</button> : null}
                    </span>
                  )}
                </div>
                <span className="lm-muted">
                  {via.drawing
                    ? `Click the crossovers a train takes here, one point on each (${via.pointCount} placed). Enter or Done finishes, Esc cancels.`
                    : selected.via
                      ? `${selected.via.length} point${selected.via.length === 1 ? '' : 's'}. Any service through this junction is routed through them, whichever way it runs. Drag a numbered point to move it.`
                      : 'Place the crossovers a train takes at this junction, and every service through it is routed that way.'}
                </span>

                <div className="lm-actions">
                  <button type="button" className="lm-btn lm-btn--primary" onClick={onSave} disabled={saving || !selected.changed}>
                    {saving ? 'Saving…' : 'Save'}
                  </button>
                  {selected.changed && !selected.isNew ? (
                    <button type="button" className="lm-btn" onClick={() => onDiscard(selected.id)}>Undo</button>
                  ) : null}
                  {selected.source === 'imported' && !selected.isNew ? null : (
                    <button type="button" className="lm-btn" onClick={onRemove} disabled={saving}>
                      {selected.isNew ? 'Discard' : selected.source === 'custom' ? 'Delete' : 'Revert'}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <span className="lm-muted">Click a marker to edit it.</span>
            )}
            {message ? <span role="status" className="lm-muted">{message}</span> : null}
          </>
        ) : null}
      </div>
    </SidebarDropdownSection>
  )
}
