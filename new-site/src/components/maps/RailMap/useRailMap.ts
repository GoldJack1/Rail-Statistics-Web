'use client'

import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'

import { ensurePmtiles } from '@/utils/pmtilesProtocol'
import { RAIL_MAX_ZOOM, tracksMapStyle } from '@/utils/tracksDarkStyle'
import { installRailOverlays, lineFeatures, type RailOverlayState } from './railOverlays'
import type { LatLng, RailMapLine, RailMapMarker, RailMapSettings } from './types'

/** Britain, to start with. */
const START_VIEW = { center: [-2.5, 54.0] as [number, number], zoom: 5.5 }

export interface RailMapEvents {
  onMapClick?: (lat: number, lng: number) => void
  onMarkerMoved?: (id: RailMapMarker['id'], lat: number, lng: number) => void
  onMarkerClick?: (id: RailMapMarker['id']) => void
  onMarkerContextMenu?: (id: RailMapMarker['id']) => void
}

export interface UseRailMapOptions extends RailMapEvents {
  settings: RailMapSettings
  lines: RailMapLine[]
  markers: RailMapMarker[]
}

/**
 * The rail map: a basemap from the maps page's style presets, the railway overlay, the page's lines and markers.
 * MapLibre needs the browser, so the map is made in an effect. Returns the element to put it in.
 */
export function useRailMap({ settings, lines, markers, ...events }: UseRailMapOptions) {
  const { basemap, showRailwayMap, operationalOnly, history } = settings

  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const [mapReady, setMapReady] = useState(false)
  /** The style the map last loaded, so it restyles only when the choice changes. */
  const appliedBasemap = useRef(basemap)
  const initialBasemap = useRef(basemap)
  /** True once the current style has loaded. A new style has none of our layers until it has. */
  const styleReady = useRef(false)
  /** What our layers should show, kept where the style-load handler can read it. */
  const overlay = useRef<RailOverlayState>({ ...settings, lines: lineFeatures(lines) })
  const handlers = useRef(events)
  const markersRef = useRef<maplibregl.Marker[]>([])
  const pendingFit = useRef<LatLng[] | null>(null)

  useEffect(() => {
    handlers.current = events
  })

  // The map, once.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    ensurePmtiles()
    const map = new maplibregl.Map({
      container,
      // `true` hides the basemap's own rail lines, so only the overlay draws track.
      style: tracksMapStyle(initialBasemap.current, true),
      ...START_VIEW,
      maxZoom: RAIL_MAX_ZOOM,
      fadeDuration: 0,
      attributionControl: { compact: true },
    })
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left')
    map.on('style.load', () => {
      styleReady.current = true
      installRailOverlays(map, overlay.current)
    })
    map.on('click', (event) => handlers.current.onMapClick?.(event.lngLat.lat, event.lngLat.lng))
    mapRef.current = map
    setMapReady(true)
    return () => {
      markersRef.current.forEach((marker) => marker.remove())
      markersRef.current = []
      map.remove()
      mapRef.current = null
      styleReady.current = false
      setMapReady(false)
    }
  }, [])

  // The basemap preset. A full reload of the style, so our layers are put back on style.load.
  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map || appliedBasemap.current === basemap) return
    appliedBasemap.current = basemap
    // The new style's layers are drawn in this basemap's colours when it loads.
    overlay.current = { ...overlay.current, basemap }
    styleReady.current = false
    map.setStyle(tracksMapStyle(basemap, true), { diff: false })
  }, [mapReady, basemap])

  // The railway overlay and the page's lines.
  useEffect(() => {
    const map = mapRef.current
    overlay.current = { ...overlay.current, showRailwayMap, operationalOnly, history, lines: lineFeatures(lines) }
    if (!mapReady || !map || !styleReady.current) return
    installRailOverlays(map, overlay.current)
  }, [mapReady, lines, showRailwayMap, operationalOnly, history])

  // The markers. A drag moves one, a click and a right-click are passed on.
  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map) return
    markersRef.current.forEach((marker) => marker.remove())
    markersRef.current = markers.map((item) => {
      const element = document.createElement('span')
      element.className = item.strong ? 'rail-map-marker rail-map-marker--strong' : 'rail-map-marker'
      element.textContent = item.label
      if (item.title) element.title = item.title
      const marker = new maplibregl.Marker({ element, draggable: item.draggable ?? false }).setLngLat([item.lng, item.lat]).addTo(map)
      // A drag ends in a click on the marker. That is not a click.
      let dragged = false
      marker.on('dragstart', () => {
        dragged = true
      })
      marker.on('dragend', () => {
        const { lat, lng } = marker.getLngLat()
        handlers.current.onMarkerMoved?.(item.id, lat, lng)
        setTimeout(() => {
          dragged = false
        }, 0)
      })
      element.addEventListener('click', (event) => {
        // The marker is not the map: a click on it must not be a click on the map under it.
        event.stopPropagation()
        if (!dragged) handlers.current.onMarkerClick?.(item.id)
      })
      element.addEventListener('contextmenu', (event) => {
        event.preventDefault()
        handlers.current.onMarkerContextMenu?.(item.id)
      })
      return marker
    })
  }, [mapReady, markers])

  const frame = (map: maplibregl.Map, coordinates: LatLng[]) => {
    if (coordinates.length === 0) return
    const bounds = new maplibregl.LngLatBounds()
    for (const [lat, lng] of coordinates) bounds.extend([lng, lat])
    map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 0 })
  }

  // A frame asked for before the map was ready is done as soon as it is.
  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map || !pendingFit.current) return
    frame(map, pendingFit.current)
    pendingFit.current = null
  }, [mapReady])

  const fitTo = (coordinates: LatLng[]) => {
    const map = mapRef.current
    if (mapReady && map) frame(map, coordinates)
    else pendingFit.current = coordinates
  }

  return { containerRef, mapReady, fitTo }
}
