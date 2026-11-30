'use client'

import { useState } from 'react'
import { BUTWideButton } from '../buttons'
import { TXTINPWideButton } from '../textInputs'
import SidebarDropdownSection from '../misc/SidebarDropdownSection/SidebarDropdownSection'
import type { EditorPlatform } from '@/hooks/useStationPlatformEditor'
import './StationPlatformEditor.css'

/** Sidebar section above Search: the platforms of the selected station, edited on the map. */
export default function StationPlatformEditorPanel({
  stationName,
  platforms,
  loading,
  saving,
  message,
  onAdd,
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
        <ul className="station-platform-editor__list">
          {platforms.map((item) => (
            <li key={item.ref}>
              <BUTWideButton type="button" width="hug" onClick={() => onFocus(item)}>
                {`P${item.ref}${item.changed ? ' •' : ''}`}
              </BUTWideButton>
              <code>{item.lat.toFixed(6)}, {item.lng.toFixed(6)}</code>
            </li>
          ))}
        </ul>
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
