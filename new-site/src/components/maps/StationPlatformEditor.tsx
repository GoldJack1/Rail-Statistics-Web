'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CornersIn, CornersOut, Minus, Plus, Stack } from '@phosphor-icons/react'
import * as maplibregl from 'maplibre-gl'
import type { Map as MapLibreMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { BUTCircleButton, BUTWideButton } from '../buttons'
import { TXTINPWideButton } from '../textInputs'
import { SidePane } from '../darwin/SidePane/SidePane'
import { ensurePmtiles } from '../darwin/ServiceJourneyMap/ServiceTracksMap'
import { ensureOrmSmoothProtocol } from '../../utils/ormSmoothTiles'
import { fetchDarwin } from '../../utils/darwinReadyFetch'
import {
  canonicalTracksBasemap,
  OPENRAILWAYMAP_MAX_ZOOM,
  tracksBasemapCredit,
  tracksMapStyle,
  TRACKS_BASEMAP_GROUPS,
  TRACKS_RAIL_CREDIT,
  type TracksBasemap,
} from '../../utils/tracksDarkStyle'
import { isLocalDevLoginBypassEnabled } from '../../utils/localDevFlags'
import '../darwin/ServiceJourneyMap/ServiceJourneyMap.css'
import './MapZoomControls.css'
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
  const shellRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const [mapReady, setMapReady] = useState<MapLibreMap | null>(null)
  const [zoom, setZoom] = useState(17)
  const [basemap, setBasemap] = useState<TracksBasemap>(storedBasemap)
  const basemapRef = useRef(basemap)
  const [layersOpen, setLayersOpen] = useState(false)
  const [immersive, setImmersive] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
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
      style: tracksMapStyle(basemapRef.current, true),
      center: [station.longitude, station.latitude],
      zoom: 17,
      minZoom: 4,
      maxZoom: OPENRAILWAYMAP_MAX_ZOOM,
      maxCanvasSize: [8192, 8192],
      attributionControl: false,
      fadeDuration: 0,
    })
    map.on('zoom', () => setZoom(map.getZoom()))
    mapRef.current = map
    setMapReady(map)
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
      setMapReady(null)
    }
  }, [station.latitude, station.longitude, addMarker])

  useEffect(() => {
    basemapRef.current = basemap
    const map = mapRef.current
    if (map) map.setStyle(tracksMapStyle(basemap, true))
  }, [basemap])

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === shellRef.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  useEffect(() => {
    mapRef.current?.resize()
  }, [fullscreen, immersive])

  const toggleFullscreen = () => {
    const shell = shellRef.current
    if (!shell) return
    if (document.fullscreenElement === shell || immersive) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
      setImmersive(false)
      return
    }
    if (typeof shell.requestFullscreen !== 'function') {
      setImmersive(true)
      return
    }
    void shell.requestFullscreen().catch(() => setImmersive(true))
  }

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
    <div ref={shellRef} className={immersive ? 'station-platform-editor station-platform-editor--immersive' : 'station-platform-editor'} role="dialog" aria-label={`Edit platforms at ${station.name}`}>
      <div ref={containerRef} className="svc-journey-map__canvas svc-journey-map__canvas--tracks station-platform-editor__map" />
      <SidePane open={layersOpen} title="Map style" onClose={() => setLayersOpen(false)}>
        {TRACKS_BASEMAP_GROUPS.map((group) => (
          <section key={group.title} className="svc-journey-map__layer-group" aria-label={group.title}>
            <h3 className="svc-journey-map__layer-title">{group.title}</h3>
            <div className="svc-journey-map__layer-grid" role="radiogroup" aria-label={group.title}>
              {group.styles.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={basemap === item.id}
                  className={basemap === item.id ? 'svc-journey-map__layer-option svc-journey-map__layer-option--on' : 'svc-journey-map__layer-option'}
                  onClick={() => {
                    try {
                      localStorage.setItem(BASEMAP_KEY, item.id)
                    } catch {
                      /* The choice still applies for this visit. */
                    }
                    setBasemap(item.id)
                    setLayersOpen(false)
                  }}
                >
                  <img className="svc-journey-map__layer-swatch" src={`/map-styles/${item.id}.jpg`} alt="" />
                  {item.label}
                </button>
              ))}
            </div>
          </section>
        ))}
      </SidePane>
      {mapReady
        ? createPortal(
            <>
              <div className="map-zoom-control">
                <BUTCircleButton
                  type="button"
                  ariaLabel="Zoom in"
                  icon={<Plus size={16} weight="bold" aria-hidden />}
                  disabled={zoom >= mapReady.getMaxZoom()}
                  onClick={() => mapReady.zoomIn()}
                />
                <BUTCircleButton
                  type="button"
                  ariaLabel="Zoom out"
                  icon={<Minus size={16} weight="bold" aria-hidden />}
                  disabled={zoom <= mapReady.getMinZoom()}
                  onClick={() => mapReady.zoomOut()}
                />
                <div className="svc-journey-map__layer">
                  <BUTCircleButton
                    type="button"
                    ariaLabel="Map style"
                    pressed={layersOpen}
                    instantAction
                    icon={<Stack size={16} weight="bold" aria-hidden />}
                    onClick={() => setLayersOpen(true)}
                  />
                </div>
              </div>
              <p className="svc-journey-map__imagery">
                {[tracksBasemapCredit(basemap), TRACKS_RAIL_CREDIT].filter(Boolean).join('\n')}
              </p>
              <div className="svc-journey-map__fullscreen">
                <BUTCircleButton
                  type="button"
                  ariaLabel={fullscreen || immersive ? 'Exit full screen' : 'Full screen'}
                  icon={fullscreen || immersive ? <CornersIn size={16} weight="bold" aria-hidden /> : <CornersOut size={16} weight="bold" aria-hidden />}
                  onClick={toggleFullscreen}
                />
              </div>
            </>,
            mapReady.getContainer(),
          )
        : null}
      <div className="station-platform-editor__panel">
        <strong>{station.name} platforms</strong>
        <span className="station-platform-editor__hint">
          {loading ? 'Loading platforms…' : 'Drag each platform to where it is, then Save.'}
        </span>
        <ul className="station-platform-editor__list">
          {platforms.map((item) => (
            <li key={item.ref}>
              <BUTWideButton
                type="button"
                width="hug"
                onClick={() => mapRef.current?.flyTo({ center: [item.lng, item.lat], zoom: Math.max(mapRef.current.getZoom(), 18) })}
              >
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
            onSubmit={addPlatform}
            placeholder="New platform"
            ariaLabel="New platform number"
            maxLength={6}
            uppercase
          />
          <BUTWideButton type="button" width="hug" onClick={addPlatform} disabled={!newRef.trim()}>Add</BUTWideButton>
        </span>
        {message ? <span role="status" className="station-platform-editor__message">{message}</span> : null}
        <span className="station-platform-editor__actions">
          <BUTWideButton type="button" width="fill" onClick={save} disabled={saving || changed === 0}>
            {saving ? 'Saving…' : `Save${changed ? ` (${changed})` : ''}`}
          </BUTWideButton>
          <BUTWideButton type="button" width="fill" onClick={onClose}>Close</BUTWideButton>
        </span>
      </div>
    </div>
  )
}
