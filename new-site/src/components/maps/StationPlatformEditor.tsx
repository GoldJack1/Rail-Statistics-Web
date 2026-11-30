'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { Map as MapLibreMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { ensurePmtiles } from '../darwin/ServiceJourneyMap/ServiceTracksMap'
import { ensureOrmSmoothProtocol } from '../../utils/ormSmoothTiles'
import { fetchDarwin } from '../../utils/darwinReadyFetch'
import {
  canonicalTracksBasemap,
  OPENRAILWAYMAP_MAX_ZOOM,
  tracksMapStyle,
  TRACKS_RAIL_CREDIT,
  type TracksBasemap,
} from '../../utils/tracksDarkStyle'
import { isLocalDevLoginBypassEnabled } from '../../utils/localDevFlags'
import './StationPlatformEditor.css'

const BASEMAP_KEY = 'rs.service-map.basemap'
const WITHIN_M = 500

type Platform = { ref: string; lat: number; lng: number; changed: boolean }

function storedBasemap(): TracksBasemap {
  try {
    return canonicalTracksBasemap(localStorage.getItem(BASEMAP_KEY)) ?? 'detailed'
  } catch {
    return 'detailed'
  }
}

function pointOf(value: unknown): { lat: number; lng: number } | null {
  const raw = value as { lat?: number; lng?: number; stand?: unknown } | null
  if (!raw) return null
  const stand = raw.stand
  if (Array.isArray(stand) && Number.isFinite(stand[0]) && Number.isFinite(stand[1])) {
    return { lat: Number(stand[0]), lng: Number(stand[1]) }
  }
  if (stand && typeof stand === 'object') {
    const at = stand as { lat?: number; lng?: number }
    if (Number.isFinite(at.lat) && Number.isFinite(at.lng)) return { lat: Number(at.lat), lng: Number(at.lng) }
  }
  return Number.isFinite(raw.lat) && Number.isFinite(raw.lng) ? { lat: Number(raw.lat), lng: Number(raw.lng) } : null
}

async function idToken(): Promise<string> {
  if (isLocalDevLoginBypassEnabled()) return ''
  const firebase = await import('@/services/firebase')
  await firebase.initializeFirebase()
  return (await firebase.getFirebaseAuth()?.currentUser?.getIdToken()) ?? ''
}

/**
 * Admin: every platform at one station on the same MapLibre and rail map the
 * service pages use. Drag a platform to where it is, then Save writes the
 * positions into platform-fixes.json on the query server.
 */
export default function StationPlatformEditor({
  station,
  onClose,
}: {
  station: { name: string; latitude: number; longitude: number }
  onClose: () => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map())
  const [platforms, setPlatforms] = useState<Platform[]>([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [newRef, setNewRef] = useState('')

  const addMarker = useCallback((platform: Platform) => {
    const map = mapRef.current
    if (!map) return
    markersRef.current.get(platform.ref)?.remove()
    const element = document.createElement('div')
    element.className = 'station-platform-editor__pin'
    element.textContent = platform.ref
    const marker = new maplibregl.Marker({ element, draggable: true })
      .setLngLat([platform.lng, platform.lat])
      .addTo(map)
    marker.on('dragend', () => {
      const at = marker.getLngLat()
      setPlatforms((list) => list.map((item) => (
        item.ref === platform.ref ? { ...item, lat: at.lat, lng: at.lng, changed: true } : item
      )))
      setMessage('')
    })
    markersRef.current.set(platform.ref, marker)
  }, [])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    ensurePmtiles()
    ensureOrmSmoothProtocol()
    const map = new maplibregl.Map({
      container,
      style: tracksMapStyle(storedBasemap(), true),
      center: [station.longitude, station.latitude],
      zoom: 17,
      minZoom: 4,
      maxZoom: OPENRAILWAYMAP_MAX_ZOOM,
      maxCanvasSize: [8192, 8192],
      attributionControl: false,
      fadeDuration: 0,
    })
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    mapRef.current = map
    const controller = new AbortController()
    const markers = markersRef.current
    void (async () => {
      try {
        const at = `st~${station.latitude}~${station.longitude}~*`
        const response = await fetchDarwin(
          `/api/darwin/platforms?at=${encodeURIComponent(at)}&fresh=${Date.now()}`,
          { signal: controller.signal, cache: 'no-store' },
        )
        const body = (await response.json()) as { coords?: Record<string, unknown> }
        const found: Platform[] = []
        for (const [key, value] of Object.entries(body.coords ?? {})) {
          if (!key.startsWith('st~')) continue
          const point = pointOf(value)
          if (point) found.push({ ref: key.slice(3), ...point, changed: false })
        }
        found.sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true }))
        setPlatforms(found)
        const place = () => found.forEach(addMarker)
        if (map.loaded()) place()
        else map.once('load', place)
        if (!found.length) setMessage('No platforms are mapped here yet. Add one below.')
      } catch {
        if (!controller.signal.aborted) setMessage('Could not load the platforms for this station.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => {
      controller.abort()
      markers.forEach((marker) => marker.remove())
      markers.clear()
      map.remove()
      mapRef.current = null
    }
  }, [station.latitude, station.longitude, addMarker])

  const addPlatform = () => {
    const ref = newRef.trim().toUpperCase().replace(/^PLATFORM\s+/, '')
    const map = mapRef.current
    if (!ref || !map || ref.length > 6) return
    if (platforms.some((item) => item.ref === ref)) {
      setMessage(`Platform ${ref} is already on the map. Drag it instead.`)
      return
    }
    const centre = map.getCenter()
    const platform = { ref, lat: centre.lat, lng: centre.lng, changed: true }
    setPlatforms((list) => [...list, platform])
    addMarker(platform)
    setNewRef('')
    setMessage('')
  }

  const save = async () => {
    const stands = platforms.filter((item) => item.changed)
    if (!stands.length) return
    setSaving(true)
    setMessage('')
    try {
      const token = await idToken()
      const response = await fetch('/api/darwin/admin/platform-fixes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          near: [station.latitude, station.longitude],
          withinM: WITHIN_M,
          stands: stands.map(({ ref, lat, lng }) => ({ ref, lat, lng })),
        }),
      })
      const body = (await response.json().catch(() => null)) as { saved?: number; mirrored?: number; message?: string; error?: string } | null
      if (!response.ok) {
        setMessage(body?.message || body?.error || `Save failed (${response.status}).`)
        return
      }
      setPlatforms((list) => list.map((item) => ({ ...item, changed: false })))
      setMessage(`Saved ${body?.saved ?? stands.length} platform${stands.length === 1 ? '' : 's'}${body?.mirrored ? ' to dev and live' : ''}. Service maps pick it up within the hour.`)
    } catch {
      setMessage('Save failed. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }

  const changed = platforms.filter((item) => item.changed).length

  return (
    <div className="station-platform-editor" role="dialog" aria-label={`Edit platforms at ${station.name}`}>
      <div ref={containerRef} className="station-platform-editor__map" />
      <div className="station-platform-editor__panel">
        <strong>{station.name} platforms</strong>
        <span className="station-platform-editor__hint">
          {loading ? 'Loading platforms…' : 'Drag each platform to where it is, then Save.'}
        </span>
        <ul className="station-platform-editor__list">
          {platforms.map((item) => (
            <li key={item.ref}>
              <button
                type="button"
                onClick={() => mapRef.current?.flyTo({ center: [item.lng, item.lat], zoom: Math.max(mapRef.current.getZoom(), 18) })}
              >
                P{item.ref}{item.changed ? ' •' : ''}
              </button>
              <code>{item.lat.toFixed(6)}, {item.lng.toFixed(6)}</code>
            </li>
          ))}
        </ul>
        <span className="station-platform-editor__add">
          <input
            value={newRef}
            onChange={(event) => setNewRef(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') addPlatform() }}
            placeholder="New platform"
            aria-label="New platform number"
            maxLength={6}
          />
          <button type="button" onClick={addPlatform} disabled={!newRef.trim()}>Add</button>
        </span>
        {message ? <span role="status" className="station-platform-editor__message">{message}</span> : null}
        <span className="station-platform-editor__actions">
          <button type="button" onClick={save} disabled={saving || changed === 0}>
            {saving ? 'Saving…' : `Save${changed ? ` (${changed})` : ''}`}
          </button>
          <button type="button" onClick={onClose}>Close</button>
        </span>
        <span className="station-platform-editor__credit">{TRACKS_RAIL_CREDIT}</span>
      </div>
    </div>
  )
}
