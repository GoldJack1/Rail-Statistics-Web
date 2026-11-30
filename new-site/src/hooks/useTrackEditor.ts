'use client'

import { useCallback, useRef, useState } from 'react'
import { fetchDarwin } from '@/utils/darwinReadyFetch'
import { adminIdToken } from '@/utils/adminIdToken'
import { junctionEdits } from '@/utils/trackSnap'
import { invalidateTrackOverrides } from '@/utils/trackOverridesOverlay'

export type TrackPoint = [number, number]
export type TrackSource = 'imported' | 'edited' | 'hidden' | 'added'

export type TrackLine = {
  id: string
  source: TrackSource
  points: TrackPoint[]
  hidden?: boolean
  name?: string
  /** TIPLOCs this line is limited to: only services calling at one of them use it. Empty means every service. */
  only?: string[]
  /** Moved or reshaped here and not saved yet. */
  changed?: boolean
  /** Drawn here and not saved yet. `id` is a temporary key until it saves. */
  isNew?: boolean
}

export type TrackTool = 'move' | 'add' | 'remove'

export type TrackBounds = { west: number; south: number; east: number; north: number }

export const TRACK_MIN_ZOOM = 13
const MAX_POINTS = 2000

/**
 * Admin: our own rail geometry in the map's current box. Imported lines can be
 * reshaped, hidden or put back, and new lines drawn. Changes are held here and
 * saved to the query server's track-overrides file. The imported file is never
 * written, so a regenerated import does not undo them.
 */
export function useTrackEditor() {
  const [lines, setLines] = useState<Record<string, TrackLine>>({})
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [drawing, setDrawing] = useState(false)
  const [draft, setDraft] = useState<TrackPoint[]>([])
  const [tool, setTool] = useState<TrackTool>('move')
  const sequence = useRef(0)
  const unsaved = useRef<Record<string, TrackLine>>({})
  const lastBounds = useRef<TrackBounds | null>(null)
  // Lines whose points moved with the selected line's, where they join it.
  const linked = useRef<Set<string>>(new Set())

  const load = useCallback(async (bounds: TrackBounds, zoom: number) => {
    lastBounds.current = bounds
    if (zoom < TRACK_MIN_ZOOM) {
      setMessage('Zoom in to see track.')
      return
    }
    const run = ++sequence.current
    setLoading(true)
    try {
      const token = await adminIdToken()
      const bbox = [bounds.west, bounds.south, bounds.east, bounds.north].map((n) => n.toFixed(5)).join(',')
      const response = await fetchDarwin(`/api/darwin/admin/tracks?bbox=${bbox}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      const body = (await response.json().catch(() => null)) as { lines?: TrackLine[]; message?: string; error?: string } | null
      if (run !== sequence.current) return
      if (!response.ok) {
        setMessage(body?.message || body?.error || `Could not load track (${response.status}).`)
        return
      }
      const next: Record<string, TrackLine> = {}
      for (const line of body?.lines ?? []) next[line.id] = line
      for (const [id, edit] of Object.entries(unsaved.current)) next[id] = edit
      setLines(next)
      setMessage('')
    } catch {
      if (run === sequence.current) setMessage('Could not load track.')
    } finally {
      if (run === sequence.current) setLoading(false)
    }
  }, [])

  const refresh = useCallback(() => {
    if (lastBounds.current) void load(lastBounds.current, TRACK_MIN_ZOOM)
  }, [load])

  const setPoints = useCallback((id: string, points: TrackPoint[]) => {
    setLines((all) => {
      const current = all[id]
      if (!current) return all
      const updated: TrackLine = {
        ...current,
        points,
        changed: true,
        source: current.source === 'imported' || current.source === 'hidden' ? 'edited' : current.source,
      }
      unsaved.current[id] = updated
      return { ...all, [id]: updated }
    })
    setMessage('')
  }, [])

  /** Points on other lines that moved with the selected one, so a junction stays joined. */
  const moveLinked = useCallback((moves: Array<{ id: string; index: number; point: TrackPoint }>) => {
    setLines((all) => {
      const next = { ...all }
      for (const move of moves) {
        const current = next[move.id]
        if (!current || move.index >= current.points.length) continue
        const points = current.points.map((p, i) => (i === move.index ? move.point : p))
        const updated: TrackLine = {
          ...current,
          points,
          changed: true,
          source: current.source === 'imported' || current.source === 'hidden' ? 'edited' : current.source,
        }
        unsaved.current[move.id] = updated
        linked.current.add(move.id)
        next[move.id] = updated
      }
      return next
    })
  }, [])

  const setName = useCallback((id: string, name: string) => {
    setLines((all) => {
      const current = all[id]
      if (!current) return all
      const updated = { ...current, name, changed: true }
      unsaved.current[id] = updated
      return { ...all, [id]: updated }
    })
  }, [])

  const selectLine = useCallback((id: string | null) => {
    linked.current = new Set()
    setSelectedId(id)
    setTool('move')
  }, [])

  const setOnly = useCallback((id: string, text: string) => {
    const only = text.split(/[\s,]+/).map((item) => item.trim().toUpperCase()).filter(Boolean).slice(0, 8)
    setLines((all) => {
      const current = all[id]
      if (!current) return all
      const updated: TrackLine = { ...current, only, changed: true }
      unsaved.current[id] = updated
      return { ...all, [id]: updated }
    })
  }, [])

  const startDraw = useCallback(() => {
    setSelectedId(null)
    setTool('move')
    setDraft([])
    setDrawing(true)
    setMessage('')
  }, [])

  const cancelDraw = useCallback(() => {
    setDrawing(false)
    setDraft([])
  }, [])

  const addDraftPoint = useCallback((lat: number, lng: number) => {
    setDraft((list) => (list.length >= MAX_POINTS ? list : [...list, [lat, lng]]))
  }, [])

  const undoDraftPoint = useCallback(() => setDraft((list) => list.slice(0, -1)), [])

  const moveDraftPoint = useCallback((index: number, point: TrackPoint) => {
    setDraft((list) => list.map((item, i) => (i === index ? point : item)))
  }, [])

  const removeDraftPoint = useCallback((index: number) => {
    setDraft((list) => list.filter((_, i) => i !== index))
  }, [])

  const finishDraw = useCallback(() => {
    if (draft.length < 2) return
    const id = `NEW${Date.now().toString(36)}`
    const line: TrackLine = { id, source: 'added', points: draft, changed: true, isNew: true }
    unsaved.current[id] = line
    setLines((all) => ({ ...all, [id]: line }))
    setSelectedId(id)
    setDrawing(false)
    setDraft([])
  }, [draft])

  const discard = useCallback((id: string) => {
    delete unsaved.current[id]
    for (const other of linked.current) delete unsaved.current[other]
    linked.current = new Set()
    setLines((all) => {
      const next = { ...all }
      delete next[id]
      return next
    })
    setSelectedId((current) => (current === id ? null : current))
    refresh()
  }, [refresh])

  const post = useCallback(async (payload: unknown) => {
    const token = await adminIdToken()
    const response = await fetch('/api/darwin/admin/tracks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(payload),
    })
    const body = (await response.json().catch(() => null)) as { mirrored?: number; message?: string; error?: string } | null
    return { response, body }
  }, [])

  const run = useCallback(async (payload: unknown, done: string, after?: () => void) => {
    setSaving(true)
    setMessage('')
    try {
      const { response, body } = await post(payload)
      if (!response.ok) {
        setMessage(body?.message || body?.error || `Failed (${response.status}).`)
        return
      }
      after?.()
      invalidateTrackOverrides()
      setMessage(`${done}${body?.mirrored ? ' on dev and live' : ''}. Routes using our rail graph pick it up within a minute.`)
      refresh()
    } catch {
      setMessage('Failed. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }, [post, refresh])

  const saveSelected = useCallback(async () => {
    const line = selectedId ? lines[selectedId] : null
    if (!line) return
    const clear = () => {
      delete unsaved.current[line.id]
      for (const id of linked.current) delete unsaved.current[id]
      linked.current = new Set()
      setSelectedId(null)
    }
    // A new or moved end that meets the middle of another line is a junction: that line gets a point there.
    const others = Object.values(lines)
      .filter((other) => other.id !== line.id && other.source !== 'hidden' && !other.hidden && !other.isNew)
      .map((other) => ({ id: other.id, points: other.points }))
    // Lines that moved with this one keep their junction, and are saved with it.
    const moved = [...linked.current]
      .filter((id) => id !== line.id && lines[id] && !lines[id].isNew)
      .map((id) => ({ id, points: lines[id].points }))
    const fromEnds = Object.entries(junctionEdits(line.points, others, line.id)).map(([id, points]) => ({ id, points }))
    const joins = [...moved, ...fromEnds.filter((join) => !moved.some((m) => m.id === join.id))]
    const note = joins.length ? ` (${joins.length} joined line${joins.length === 1 ? '' : 's'} kept with it)` : ''
    if (line.isNew) {
      await run({ add: [{ points: line.points, name: line.name, only: line.only }], ...(joins.length ? { edit: joins } : {}) }, `Track added${note}`, clear)
    } else {
      await run({ edit: [{ id: line.id, points: line.points, ...(line.only ? { only: line.only.length ? line.only : null } : {}) }, ...joins] }, `Track saved${note}`, clear)
    }
  }, [lines, selectedId, run])

  /** Hide an imported line, or put a hidden or edited one back to how it was imported. */
  const hideSelected = useCallback(async () => {
    const line = selectedId ? lines[selectedId] : null
    if (!line || line.isNew) return
    await run({ hide: [line.id] }, 'Track hidden', () => {
      delete unsaved.current[line.id]
      setSelectedId(null)
    })
  }, [lines, selectedId, run])

  const restoreSelected = useCallback(async () => {
    const line = selectedId ? lines[selectedId] : null
    if (!line || line.isNew) return
    await run({ restore: [line.id] }, 'Back to the imported track', () => {
      delete unsaved.current[line.id]
      setSelectedId(null)
    })
  }, [lines, selectedId, run])

  const removeSelected = useCallback(async () => {
    const line = selectedId ? lines[selectedId] : null
    if (!line) return
    if (line.isNew) {
      discard(line.id)
      return
    }
    await run({ remove: [line.id] }, 'Track deleted', () => {
      delete unsaved.current[line.id]
      setSelectedId(null)
    })
  }, [lines, selectedId, run, discard])

  return {
    lines: Object.values(lines),
    selected: selectedId ? lines[selectedId] ?? null : null,
    selectedId,
    setSelectedId: selectLine,
    tool,
    setTool,
    loading,
    saving,
    message,
    drawing,
    draft,
    load,
    setPoints,
    moveLinked,
    setName,
    setOnly,
    startDraw,
    cancelDraw,
    addDraftPoint,
    undoDraftPoint,
    moveDraftPoint,
    removeDraftPoint,
    finishDraw,
    discard,
    saveSelected,
    hideSelected,
    restoreSelected,
    removeSelected,
  }
}
