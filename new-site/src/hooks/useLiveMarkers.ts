'use client'

import { useCallback, useRef, useState } from 'react'
import { fetchDarwin } from '@/utils/darwinReadyFetch'
import { adminIdToken } from '@/utils/adminIdToken'

export type LiveMarkerKind = 'station' | 'junction' | 'signal' | 'other'
export type LiveMarkerSource = 'imported' | 'override' | 'custom'

export type LiveMarker = {
  id: string
  lat: number
  lng: number
  name: string
  kind: LiveMarkerKind
  source: LiveMarkerSource
  importedLat?: number
  importedLng?: number
  /** A line across the tracks: the marker is drawn where each route crosses it. */
  gate?: Array<[number, number]> | null
  /** Points a train through this TIPLOC must run through: the crossovers it takes. */
  via?: Array<[number, number]> | null
  /** Edited here and not saved yet. */
  changed?: boolean
  /** Placed here and not saved yet. `id` is a temporary key until it saves. */
  isNew?: boolean
  /** A TIPLOC code typed for a new point, so it also stands in on service maps. */
  tiploc?: string
}

export type MarkerBounds = { west: number; south: number; east: number; north: number }

export const MARKER_MIN_ZOOM = 11

/**
 * Admin: the live data markers (TIPLOC locations the service maps use, plus
 * hand-placed signals and others) for the map's current box. Edits are held
 * here and saved to the query server's marker-overrides file, which the daily
 * import never touches.
 */
export function useLiveMarkers() {
  const [markers, setMarkers] = useState<Record<string, LiveMarker>>({})
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const sequence = useRef(0)
  const unsaved = useRef<Record<string, LiveMarker>>({})
  const lastBounds = useRef<MarkerBounds | null>(null)

  const load = useCallback(async (bounds: MarkerBounds, zoom: number) => {
    lastBounds.current = bounds
    if (zoom < MARKER_MIN_ZOOM) {
      setMessage('Zoom in to see markers.')
      return
    }
    const run = ++sequence.current
    setLoading(true)
    try {
      const token = await adminIdToken()
      const bbox = [bounds.west, bounds.south, bounds.east, bounds.north].map((n) => n.toFixed(5)).join(',')
      const response = await fetchDarwin(`/api/darwin/admin/markers?bbox=${bbox}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      const body = (await response.json().catch(() => null)) as { markers?: LiveMarker[]; message?: string; error?: string } | null
      if (run !== sequence.current) return
      if (!response.ok) {
        setMessage(body?.message || body?.error || `Could not load markers (${response.status}).`)
        return
      }
      const next: Record<string, LiveMarker> = {}
      for (const marker of body?.markers ?? []) next[marker.id] = marker
      for (const [id, edit] of Object.entries(unsaved.current)) next[id] = edit
      setMarkers(next)
      setMessage('')
    } catch {
      if (run === sequence.current) setMessage('Could not load markers.')
    } finally {
      if (run === sequence.current) setLoading(false)
    }
  }, [])

  const edit = useCallback((id: string, patch: Partial<LiveMarker>) => {
    setMarkers((all) => {
      const current = all[id]
      if (!current) return all
      const updated = { ...current, ...patch, changed: true }
      unsaved.current[id] = updated
      return { ...all, [id]: updated }
    })
    setMessage('')
  }, [])

  const add = useCallback((lat: number, lng: number) => {
    const id = `NEW${Date.now().toString(36)}`
    const marker: LiveMarker = { id, lat, lng, name: '', kind: 'signal', source: 'custom', isNew: true, changed: true }
    unsaved.current[id] = marker
    setMarkers((all) => ({ ...all, [id]: marker }))
    setSelectedId(id)
    setMessage('')
  }, [])

  const discard = useCallback((id: string) => {
    delete unsaved.current[id]
    setMarkers((all) => {
      const next = { ...all }
      delete next[id]
      return next
    })
    setSelectedId((current) => (current === id ? null : current))
    if (lastBounds.current) void load(lastBounds.current, MARKER_MIN_ZOOM)
  }, [load])

  const post = useCallback(async (payload: unknown) => {
    const token = await adminIdToken()
    const response = await fetch('/api/darwin/admin/markers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(payload),
    })
    const body = (await response.json().catch(() => null)) as { saved?: number; mirrored?: number; message?: string; error?: string } | null
    return { response, body }
  }, [])

  const refresh = useCallback(() => {
    if (lastBounds.current) void load(lastBounds.current, MARKER_MIN_ZOOM)
  }, [load])

  const saveSelected = useCallback(async () => {
    const marker = selectedId ? markers[selectedId] : null
    if (!marker) return
    setSaving(true)
    setMessage('')
    try {
      const tiploc = marker.isNew ? (marker.tiploc || '').trim().toUpperCase() : ''
      const point = marker.isNew
        ? { id: tiploc || undefined, custom: !tiploc, lat: marker.lat, lng: marker.lng, name: marker.name, kind: marker.kind, gate: marker.gate, via: marker.via }
        : { id: marker.id, lat: marker.lat, lng: marker.lng, name: marker.name, kind: marker.kind, custom: marker.source === 'custom', gate: marker.gate, via: marker.via }
      const { response, body } = await post({ points: [point] })
      if (!response.ok) {
        setMessage(body?.message || body?.error || `Save failed (${response.status}).`)
        return
      }
      delete unsaved.current[marker.id]
      setSelectedId(null)
      setMessage(`Saved${body?.mirrored ? ' to dev and live' : ''}. Service maps pick it up within a minute.`)
      refresh()
    } catch {
      setMessage('Save failed. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }, [markers, selectedId, post, refresh])

  /** An override goes back to the imported position. A custom point is deleted. */
  const removeSelected = useCallback(async () => {
    const marker = selectedId ? markers[selectedId] : null
    if (!marker) return
    if (marker.isNew) {
      discard(marker.id)
      return
    }
    setSaving(true)
    setMessage('')
    try {
      const { response, body } = await post({ remove: [marker.id] })
      if (!response.ok) {
        setMessage(body?.message || body?.error || `Could not remove (${response.status}).`)
        return
      }
      delete unsaved.current[marker.id]
      setSelectedId(null)
      setMessage(marker.source === 'custom' ? 'Marker deleted.' : 'Back to the imported position.')
      refresh()
    } catch {
      setMessage('Could not remove the marker.')
    } finally {
      setSaving(false)
    }
  }, [markers, selectedId, post, refresh, discard])

  return {
    markers: Object.values(markers),
    selected: selectedId ? markers[selectedId] ?? null : null,
    selectedId,
    setSelectedId,
    loading,
    saving,
    message,
    load,
    edit,
    add,
    discard,
    saveSelected,
    removeSelected,
    refresh,
  }
}
