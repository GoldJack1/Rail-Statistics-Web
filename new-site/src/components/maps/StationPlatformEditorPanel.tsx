'use client'

import { useState } from 'react'
import { BUTWideButton } from '../buttons'
import { TXTINPWideButton } from '../textInputs'
import SidebarDropdownSection from '../misc/SidebarDropdownSection/SidebarDropdownSection'
import type { EditorPlatform } from '@/hooks/useStationPlatformEditor'
import '../cards/StationsTableView/StationsTableView.css'
import './StationPlatformEditor.css'

/** A platform name that renames on Enter or when it loses focus. */
function RenameCell({ value, onRename }: { value: string; onRename: (next: string) => boolean }) {
  const [draft, setDraft] = useState(value)
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setDraft(value)
  }
  const commit = () => {
    if (draft.trim().toUpperCase() === value) return
    if (!onRename(draft)) setDraft(value)
  }
  return (
    <TXTINPWideButton
      value={draft}
      onChange={setDraft}
      onSubmit={commit}
      onBlur={commit}
      ariaLabel={`Platform ${value} name`}
      maxLength={6}
      uppercase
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
                      <RenameCell value={item.ref} onRename={(next) => onRename(item.ref, next)} />
                    </td>
                    <td>{item.lat.toFixed(6)}</td>
                    <td>{item.lng.toFixed(6)}</td>
                    <td>
                      <BUTWideButton type="button" width="hug" onClick={() => onFocus(item)} ariaLabel={`Show platform ${item.ref} on the map`}>
                        Show
                      </BUTWideButton>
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
