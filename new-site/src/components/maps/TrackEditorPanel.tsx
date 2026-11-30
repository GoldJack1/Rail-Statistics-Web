'use client'

import { TXTINPWideButton } from '../textInputs'
import type { TrackLine } from '@/hooks/useTrackEditor'
import './StationPlatformEditor.css'

const SOURCE_LABEL: Record<TrackLine['source'], string> = {
  imported: 'Imported',
  edited: 'Edited',
  hidden: 'Hidden',
  added: 'Drawn by hand',
}

/** Admin: edit our own rail geometry. Imported lines are overlaid, never overwritten. */
export default function TrackEditorPanel({
  count,
  loading,
  saving,
  message,
  drawing,
  draftCount,
  selected,
  onDraw,
  onFinishDraw,
  onUndoDraw,
  onCancelDraw,
  onName,
  onSave,
  onUndo,
  onHide,
  onRestore,
  onRemove,
}: {
  count: number
  loading: boolean
  saving: boolean
  message: string
  drawing: boolean
  draftCount: number
  selected: TrackLine | null
  onDraw: () => void
  onFinishDraw: () => void
  onUndoDraw: () => void
  onCancelDraw: () => void
  onName: (id: string, name: string) => void
  onSave: () => void
  onUndo: () => void
  onHide: () => void
  onRestore: () => void
  onRemove: () => void
}) {
  const imported = selected && !selected.isNew && selected.source !== 'added'
  return (
    <>
      <div className="lm-row">
        <span className="lm-muted">{loading ? 'Loading…' : `${count} lines in view`}</span>
        {drawing ? null : (
          <button type="button" className="lm-btn" onClick={onDraw}>+ Draw track</button>
        )}
      </div>

      {drawing ? (
        <div className="lm-card">
          <span className="lm-muted">
            Click along the new track ({draftCount} point{draftCount === 1 ? '' : 's'}). Points snap to nearby track, so a junction joins the old line. Hold Shift to place freely. Enter or Done finishes, Esc cancels.
          </span>
          <div className="lm-actions">
            <button type="button" className="lm-btn lm-btn--primary" onClick={onFinishDraw} disabled={draftCount < 2}>Done</button>
            <button type="button" className="lm-btn" onClick={onUndoDraw} disabled={draftCount === 0}>Undo point</button>
            <button type="button" className="lm-btn" onClick={onCancelDraw}>Cancel</button>
          </div>
        </div>
      ) : selected ? (
        <div className="lm-card">
          <div className="lm-row">
            <strong className="lm-title">{selected.isNew ? 'New track' : SOURCE_LABEL[selected.source]}</strong>
            <span className="lm-muted">
              {selected.points.length} points
              {selected.changed ? <span className="lm-unsaved"> · unsaved</span> : null}
            </span>
          </div>
          {selected.source === 'added' ? (
            <TXTINPWideButton
              value={selected.name ?? ''}
              onChange={(value) => onName(selected.id, value)}
              placeholder="Name (optional)"
              ariaLabel="Track name"
              maxLength={80}
            />
          ) : null}
          <span className="lm-muted">
            Drag a point to move it, and it snaps to nearby track (hold Shift to move freely). Click a small dot to add a point. Right-click a point to remove it.
          </span>
          <div className="lm-actions">
            <button type="button" className="lm-btn lm-btn--primary" onClick={onSave} disabled={saving || !selected.changed}>
              {saving ? 'Saving…' : 'Save'}
            </button>
            {selected.changed && !selected.isNew ? <button type="button" className="lm-btn" onClick={onUndo}>Undo</button> : null}
            {selected.isNew ? <button type="button" className="lm-btn" onClick={onRemove}>Discard</button> : null}
          </div>
          <div className="lm-actions">
            {imported && selected.source !== 'hidden' ? (
              <button type="button" className="lm-btn" onClick={onHide} disabled={saving}>Hide line</button>
            ) : null}
            {imported && (selected.source === 'hidden' || selected.source === 'edited') ? (
              <button type="button" className="lm-btn" onClick={onRestore} disabled={saving}>
                {selected.source === 'hidden' ? 'Show again' : 'Revert to imported'}
              </button>
            ) : null}
            {!selected.isNew && selected.source === 'added' ? (
              <button type="button" className="lm-btn" onClick={onRemove} disabled={saving}>Delete</button>
            ) : null}
          </div>
        </div>
      ) : (
        <span className="lm-muted">Click a line to edit it, or draw a new track.</span>
      )}

      <div className="lm-legend">
        <span><i style={{ background: '#22b8cf' }} /> Imported</span>
        <span><i style={{ background: '#ff922b' }} /> Edited</span>
        <span><i style={{ background: '#51cf66' }} /> Drawn</span>
        <span><i style={{ background: '#fa5252' }} /> Hidden</span>
      </div>
      {message ? <span role="status" className="lm-muted">{message}</span> : null}
    </>
  )
}
