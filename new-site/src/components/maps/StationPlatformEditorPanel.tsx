'use client'

import { useState } from 'react'
import { Eye } from '@phosphor-icons/react'
import { BUTCircleButton, BUTWideButton } from '../buttons'
import { TXTINPWideButton } from '../textInputs'
import SidebarDropdownSection from '../misc/SidebarDropdownSection/SidebarDropdownSection'
import type { EditorPlatform } from '@/hooks/useStationPlatformEditor'
import '../cards/StationsTableView/StationsTableView.css'
import './StationPlatformEditor.css'

/** A bare text cell: a platform name or a coordinate, applied on Enter or when it loses focus. */
function EditCell({
  value,
  label,
  onCommit,
  width,
  numeric = false,
}: {
  value: string
  label: string
  /** True when the new text was accepted. */
  onCommit: (next: string) => boolean
  width: string
  numeric?: boolean
}) {
  const [draft, setDraft] = useState(value)
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setDraft(value)
  }
  const commit = () => {
    if (draft.trim().toUpperCase() === value.toUpperCase()) return
    if (!onCommit(draft)) setDraft(value)
  }
  return (
    <input
      className="station-platform-editor__cell-input"
      style={{ width }}
      value={draft}
      aria-label={label}
      inputMode={numeric ? 'decimal' : undefined}
      spellCheck={false}
      autoCapitalize="characters"
      maxLength={numeric ? 12 : 6}
      onChange={(event) => setDraft(numeric ? event.target.value : event.target.value.toUpperCase())}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') {
          setDraft(value)
          event.currentTarget.blur()
        }
      }}
      onBlur={commit}
    />
  )
}

/** Sidebar section above Search: the platforms of the selected station, edited on the map. */
export default function StationPlatformEditorPanel({
  stationName,
  platforms,
  loading,
  saving,
  message,
  onAdd,
  onRename,
  onMove,
  onSave,
  onClose,
  onFocus,
  stationMove,
  stationMoveStaged,
  onStageStationMove,
  onResetStationMove,
}: {
  stationName: string
  platforms: EditorPlatform[]
  loading: boolean
  saving: boolean
  message: string
  onAdd: (ref: string) => boolean
  onRename: (from: string, to: string) => boolean
  onMove: (ref: string, at: { lat: number; lng: number }) => void
  onSave: () => void
  onClose: () => void
  onFocus: (platform: EditorPlatform) => void
  /** Where the station marker was dragged to, if it was. */
  stationMove: { lat: number; lng: number } | null
  stationMoveStaged: boolean
  onStageStationMove: () => void
  onResetStationMove: () => void
}) {
  const [expanded, setExpanded] = useState(true)
  const [newRef, setNewRef] = useState('')
  const changed = platforms.filter((item) => item.changed).length

  const add = () => {
    if (onAdd(newRef)) setNewRef('')
  }

  return (
    <SidebarDropdownSection title="Edit platforms" expanded={expanded} onExpandedChange={setExpanded}>
      <div className="station-platform-editor__panel">
        <strong>{stationName}</strong>
        <span className="station-platform-editor__hint">
          {loading ? 'Loading platforms…' : 'Drag each platform pin on the map to where it is, then Save.'}
        </span>
        <div className="station-platform-editor__station">
          <strong>Station marker</strong>
          <span className="station-platform-editor__hint">
            Drag the blue station marker on the map to move the station itself.
          </span>
          {stationMove ? (
            <>
              <code>{stationMove.lat.toFixed(6)}, {stationMove.lng.toFixed(6)}</code>
              <span className="station-platform-editor__actions">
                <BUTWideButton type="button" width="fill" onClick={onStageStationMove} disabled={stationMoveStaged}>
                  {stationMoveStaged ? 'Staged for review' : 'Stage station move'}
                </BUTWideButton>
                <BUTWideButton type="button" width="fill" onClick={onResetStationMove}>Undo</BUTWideButton>
              </span>
              {stationMoveStaged ? (
                <span className="station-platform-editor__hint">
                  Added to pending changes. Publish it from Pending changes in Admin.
                </span>
              ) : null}
            </>
          ) : null}
        </div>
        <div className="stations-table-panel">
          <div className="stations-table-wrap">
            <table className="stations-table station-platform-editor__table">
              <thead>
                <tr>
                  <th scope="col"><span className="station-platform-editor__th">Platform</span></th>
                  <th scope="col"><span className="station-platform-editor__th">Latitude</span></th>
                  <th scope="col"><span className="station-platform-editor__th">Longitude</span></th>
                  <th scope="col"><span className="station-platform-editor__sr">Show on map</span></th>
                </tr>
              </thead>
              <tbody>
                {platforms.map((item, index) => (
                  <tr
                    key={item.ref}
                    className={[
                      'stations-table__row',
                      index % 2 === 1 ? 'stations-table__row--striped' : '',
                      item.changed ? 'station-platform-editor__row--changed' : '',
                    ].filter(Boolean).join(' ')}
                  >
                    <td>
                      <EditCell value={item.ref} label={`Platform ${item.ref} name`} width="3.5rem" onCommit={(next) => onRename(item.ref, next)} />
                    </td>
                    <td>
                      <EditCell
                        numeric
                        value={item.lat.toFixed(6)}
                        label={`Platform ${item.ref} latitude`}
                        width="6.5rem"
                        onCommit={(next) => {
                          const lat = Number(next)
                          if (!Number.isFinite(lat) || lat < 49 || lat > 61) return false
                          onMove(item.ref, { lat, lng: item.lng })
                          return true
                        }}
                      />
                    </td>
                    <td>
                      <EditCell
                        numeric
                        value={item.lng.toFixed(6)}
                        label={`Platform ${item.ref} longitude`}
                        width="6.5rem"
                        onCommit={(next) => {
                          const lng = Number(next)
                          if (!Number.isFinite(lng) || lng < -9 || lng > 2.5) return false
                          onMove(item.ref, { lat: item.lat, lng })
                          return true
                        }}
                      />
                    </td>
                    <td>
                      <BUTCircleButton
                        type="button"
                        ariaLabel={`Show platform ${item.ref} on the map`}
                        title="Show on map"
                        icon={<Eye size={16} weight="bold" aria-hidden />}
                        onClick={() => onFocus(item)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <span className="station-platform-editor__add">
          <TXTINPWideButton
            value={newRef}
            onChange={setNewRef}
            onSubmit={add}
            placeholder="New platform"
            ariaLabel="New platform number"
            maxLength={6}
            uppercase
          />
          <BUTWideButton type="button" width="hug" onClick={add} disabled={!newRef.trim()}>Add</BUTWideButton>
        </span>
        {message ? <span role="status" className="station-platform-editor__message">{message}</span> : null}
        <span className="station-platform-editor__actions">
          <BUTWideButton type="button" width="fill" onClick={onSave} disabled={saving || changed === 0}>
            {saving ? 'Saving…' : `Save${changed ? ` (${changed})` : ''}`}
          </BUTWideButton>
          <BUTWideButton type="button" width="fill" onClick={onClose}>Close</BUTWideButton>
        </span>
      </div>
    </SidebarDropdownSection>
  )
}
