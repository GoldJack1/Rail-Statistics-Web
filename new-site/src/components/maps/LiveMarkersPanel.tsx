'use client'

import { Check } from '@phosphor-icons/react'
import { BUTWideButton } from '../buttons'
import { TXTINPWideButton } from '../textInputs'
import SidebarDropdownSection from '../misc/SidebarDropdownSection/SidebarDropdownSection'
import type { LiveMarker, LiveMarkerKind } from '@/hooks/useLiveMarkers'
import type { JunctionProposal } from '@/hooks/useJunctionDetect'
import { useState } from 'react'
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

export type AdminMapView = 'stations' | 'markers'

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
  detect,
  gate,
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
  gate: {
    drawing: boolean
    waitingForSecond: boolean
    onDraw: () => void
    onCancel: () => void
    onClear: () => void
  }
  detect: {
    drawing: boolean
    vertexCount: number
    proposals: JunctionProposal[]
    detecting: boolean
    saving: boolean
    message: string
    reviewed: boolean
    onStart: () => void
    onCancel: () => void
    onUndo: () => void
    onFinish: () => void
    onToggle: (id: number) => void
    onSetAll: (checked: boolean) => void
    onSave: (namePrefix: string) => void
  }
}) {
  const [namePrefix, setNamePrefix] = useState('')
  const chosen = detect.proposals.filter((item) => item.checked).length
  return (
    <SidebarDropdownSection title="Admin map view" expanded onExpandedChange={() => {}}>
      <div className="station-platform-editor__panel">
        <span className="station-platform-editor__actions">
          <BUTWideButton type="button" width="fill" pressed={view === 'stations'} onClick={() => onViewChange('stations')}>
            Stations
          </BUTWideButton>
          <BUTWideButton type="button" width="fill" pressed={view === 'markers'} onClick={() => onViewChange('markers')}>
            Live data markers
          </BUTWideButton>
        </span>
        {view === 'markers' ? (
          <>
            <span className="station-platform-editor__hint">
              {loading ? 'Loading markers…' : `${count} markers in view. Imported points are overlaid, never overwritten, so the daily import keeps running as normal.`}
            </span>
            <div className="stations-date-opened-checklist" role="group" aria-label="Marker types to show">
              {KINDS.map((kind) => (
                <label key={kind.id} className="stations-date-opened-checklist__item">
                  <span className="stations-date-opened-checklist__control">
                    <input type="checkbox" checked={kinds[kind.id]} onChange={() => onToggleKind(kind.id)} />
                    <span className="stations-date-opened-checklist__box" aria-hidden>
                      <Check className="stations-date-opened-checklist__check" size={12} weight="bold" />
                    </span>
                  </span>
                  <span className="live-marker-kind">
                    <span className="live-marker-kind__dot" style={{ backgroundColor: KIND_COLOURS[kind.id] }} aria-hidden />
                    {kind.label}s ({kindCounts[kind.id]})
                  </span>
                </label>
              ))}
            </div>
            <BUTWideButton type="button" width="fill" pressed={addMode} onClick={() => onAddModeChange(!addMode)}>
              {addMode ? 'Click the map to place… (Esc)' : 'Add marker'}
            </BUTWideButton>
            <div className="station-platform-editor__station">
              <strong>Find junctions</strong>
              {detect.drawing ? (
                <>
                  <span className="station-platform-editor__hint">
                    Click the map to outline an area ({detect.vertexCount} points). Click the first point again or press Finish to detect. Esc cancels.
                  </span>
                  <span className="station-platform-editor__actions">
                    <BUTWideButton type="button" width="fill" onClick={detect.onFinish} disabled={detect.vertexCount < 3}>Finish</BUTWideButton>
                    <BUTWideButton type="button" width="fill" onClick={detect.onUndo} disabled={detect.vertexCount === 0}>Undo</BUTWideButton>
                    <BUTWideButton type="button" width="fill" onClick={detect.onCancel}>Cancel</BUTWideButton>
                  </span>
                </>
              ) : (
                <>
                  <span className="station-platform-editor__hint">
                    Outline an area and every place the lines split or join in it is proposed as a junction.
                  </span>
                  <BUTWideButton type="button" width="fill" onClick={detect.onStart} disabled={detect.detecting || detect.saving}>
                    {detect.detecting ? 'Detecting…' : detect.reviewed ? 'Draw another area' : 'Draw area to find junctions'}
                  </BUTWideButton>
                </>
              )}
              {detect.proposals.length ? (
                <>
                  <span className="station-platform-editor__hint">
                    {detect.proposals.length} found, {chosen} ticked. Ones near an existing marker start unticked.
                  </span>
                  <span className="station-platform-editor__actions">
                    <BUTWideButton type="button" width="fill" onClick={() => detect.onSetAll(true)}>Tick all</BUTWideButton>
                    <BUTWideButton type="button" width="fill" onClick={() => detect.onSetAll(false)}>Untick all</BUTWideButton>
                  </span>
                  <div className="stations-date-opened-checklist" role="group" aria-label="Proposed junctions">
                    {detect.proposals.map((item) => (
                      <label key={item.id} className="stations-date-opened-checklist__item">
                        <span className="stations-date-opened-checklist__control">
                          <input type="checkbox" checked={item.checked} onChange={() => detect.onToggle(item.id)} />
                          <span className="stations-date-opened-checklist__box" aria-hidden>
                            <Check className="stations-date-opened-checklist__check" size={12} weight="bold" />
                          </span>
                        </span>
                        <span>
                          Junction {item.id} · {item.switches} switch{item.switches === 1 ? '' : 'es'}
                          {item.existing ? ` · near ${item.existing.name || item.existing.id} (${item.existing.metres} m)` : ''}
                        </span>
                      </label>
                    ))}
                  </div>
                  <TXTINPWideButton
                    value={namePrefix}
                    onChange={setNamePrefix}
                    placeholder="Name prefix (optional)"
                    ariaLabel="Name prefix for the new junctions"
                    maxLength={60}
                  />
                  <BUTWideButton type="button" width="fill" onClick={() => detect.onSave(namePrefix)} disabled={detect.saving || chosen === 0}>
                    {detect.saving ? 'Saving…' : `Save ${chosen} junction${chosen === 1 ? '' : 's'}`}
                  </BUTWideButton>
                </>
              ) : null}
              {detect.message ? <span role="status" className="station-platform-editor__message">{detect.message}</span> : null}
            </div>
            {selected ? (
              <div className="station-platform-editor__station">
                <strong>{selected.isNew ? 'New marker' : selected.id}</strong>
                <span className="station-platform-editor__hint">
                  {selected.source === 'imported' ? 'Imported position' : selected.source === 'override' ? 'Moved from the imported position' : 'Hand-placed'}
                  {' · drag the highlighted marker to move it'}
                </span>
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
                <span className="station-platform-editor__actions">
                  {KINDS.map((kind) => (
                    <BUTWideButton
                      key={kind.id}
                      type="button"
                      width="fill"
                      pressed={selected.kind === kind.id}
                      onClick={() => onEdit(selected.id, { kind: kind.id })}
                    >
                      {kind.label}
                    </BUTWideButton>
                  ))}
                </span>
                <code>{selected.lat.toFixed(6)}, {selected.lng.toFixed(6)}</code>
                <strong>Line across the tracks</strong>
                <span className="station-platform-editor__hint">
                  {gate.drawing
                    ? gate.waitingForSecond
                      ? 'Click the other side of the tracks to finish the line. Esc cancels.'
                      : 'Click one side of the tracks to start the line. Esc cancels.'
                    : selected.gate
                      ? 'Set. On a service map this marker is drawn where the route crosses the line, so it sits on the track the train takes.'
                      : 'Draw a line across the tracks and the marker is drawn where each route crosses it, on the track the train takes.'}
                </span>
                <span className="station-platform-editor__actions">
                  {gate.drawing ? (
                    <BUTWideButton type="button" width="fill" onClick={gate.onCancel}>Cancel line</BUTWideButton>
                  ) : (
                    <BUTWideButton type="button" width="fill" onClick={gate.onDraw} disabled={selected.source === 'custom' && !(selected.isNew && Boolean(selected.tiploc))}>
                      {selected.gate ? 'Redraw line' : 'Draw line'}
                    </BUTWideButton>
                  )}
                  {selected.gate && !gate.drawing ? <BUTWideButton type="button" width="fill" onClick={gate.onClear}>Clear line</BUTWideButton> : null}
                </span>
                <span className="station-platform-editor__actions">
                  <BUTWideButton type="button" width="fill" onClick={onSave} disabled={saving || !selected.changed}>
                    {saving ? 'Saving…' : 'Save'}
                  </BUTWideButton>
                  {selected.source === 'imported' && !selected.isNew ? null : (
                    <BUTWideButton type="button" width="fill" onClick={onRemove} disabled={saving}>
                      {selected.isNew ? 'Discard' : selected.source === 'custom' ? 'Delete' : 'Revert'}
                    </BUTWideButton>
                  )}
                  {selected.changed && !selected.isNew ? (
                    <BUTWideButton type="button" width="fill" onClick={() => onDiscard(selected.id)}>Undo</BUTWideButton>
                  ) : null}
                </span>
              </div>
            ) : (
              <span className="station-platform-editor__hint">Click a marker to edit it.</span>
            )}
            {message ? <span role="status" className="station-platform-editor__message">{message}</span> : null}
          </>
        ) : null}
      </div>
    </SidebarDropdownSection>
  )
}
