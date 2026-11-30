'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CornersIn, CornersOut, Minus, NavigationArrow, Plus, Stack } from '@phosphor-icons/react'
import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { BUTCircleButton } from '../buttons'
import { SidePane } from '../darwin/SidePane/SidePane'
import { ensurePmtiles } from '../darwin/ServiceJourneyMap/ServiceTracksMap'
import {
  NETWORK_LABELS,
  isNetworkCollection,
  type NetworkCollectionId,
  type NetworkViewFilter,
} from '../../constants/stationCollections'
import {
  NETWORK_MAP_COLORS,
  NETWORK_MAP_FALLBACK_COLOR,
  PENDING_NEW_STATION_MAP_COLOR,
  SELECTED_MARKER_BORDER_COLOR,
} from '../../constants/stationNetworkMapColors'
import { getStationMapKey, getStationNetworkCollectionId } from '../../utils/stationAreaSlug'
import { isValidStationCoordinate } from '../../utils/stationCoordinates'
import { LIGHTRAIL_COLLECTION_ID } from '../../utils/lightRailStationFields'
import { isStationVisibleInTimelineStep, type SuperTramTimelineCutoff } from '../../utils/superTramTimeline'
import { STATIONS_MAP_EMPTY_CENTER, STATIONS_MAP_FIT_MAX_ZOOM, STATIONS_MAP_SINGLE_STATION_ZOOM } from '../../utils/mapsFitBounds'
import { ensureOrmSmoothProtocol } from '../../utils/ormSmoothTiles'
import {
  canonicalTracksBasemap,
  OPENRAILWAYMAP_MAX_ZOOM,
  TRACKS_BASEMAP_GROUPS,
  TRACKS_RAIL_CREDIT,
  tracksBasemapCredit,
  tracksMapStyle,
  type TracksBasemap,
} from '../../utils/tracksDarkStyle'
import type { EditorPlatform } from '../../hooks/useStationPlatformEditor'
import type { LiveMarker, MarkerBounds } from '../../hooks/useLiveMarkers'
import type { JunctionProposal, LatLng } from '../../hooks/useJunctionDetect'
import type { Station } from '../../types'
import { MapAddStationContextMenu, type MapAddStationContextMenuState } from './MapAddStationContextMenu'
import { MapSelectedCardDock } from './MapSelectedCardDock'
import '../darwin/ServiceJourneyMap/ServiceJourneyMap.css'
import './MapZoomControls.css'
import './MapUserLocation.css'
import './StationsOsmMap.css'
import './StationPlatformEditor.css'

const BASEMAP_KEY = 'rs.service-map.basemap'
const VIEW_KEY = 'rs.stations-tracks-map.view'
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
// Stable defaults: a fresh Set or array per render would rebuild every pin on each click.
const NO_KEYS: ReadonlySet<string> = new Set<string>()
const NO_PLATFORMS: EditorPlatform[] = []
const NO_MARKERS: LiveMarker[] = []
const NO_VERTICES: LatLng[] = []
const NO_PROPOSALS: JunctionProposal[] = []

function storedBasemap(): TracksBasemap {
  try {
    return canonicalTracksBasemap(localStorage.getItem(BASEMAP_KEY)) ?? 'detailed'
  } catch {
    return 'detailed'
  }
}

function readView(network: string): { lat: number; lng: number; zoom: number } | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(`${VIEW_KEY}.${network}`) || 'null')
    return raw && Number.isFinite(raw.lat) && Number.isFinite(raw.lng) && Number.isFinite(raw.zoom) ? raw : null
  } catch {
    return null
  }
}

function writeView(network: string, view: { lat: number; lng: number; zoom: number } | null) {
  try {
    if (view) sessionStorage.setItem(`${VIEW_KEY}.${network}`, JSON.stringify(view))
    else sessionStorage.removeItem(`${VIEW_KEY}.${network}`)
  } catch {
    /* The camera is simply not remembered. */
  }
}

function legendCollection(station: Station, networkView: NetworkViewFilter): NetworkCollectionId | null {
  const id =
    station.sourceCollectionId && isNetworkCollection(station.sourceCollectionId)
      ? station.sourceCollectionId
      : getStationNetworkCollectionId(station, networkView !== 'all' ? networkView : undefined)
  return id && isNetworkCollection(id) ? id : null
}

interface StationsTracksMapProps {
  stations: Station[]
  publishedStations: Station[]
  pendingNewStationKeys?: ReadonlySet<string>
  networkView: NetworkViewFilter
  selectedStationId: string | null
  onStationSelect: (station: Station) => void
  onStationClear: () => void
  allowAddStation?: boolean
  addStationMode?: boolean
  onAddStationAtLocation?: (latitude: number, longitude: number) => void
  onAddStationModeChange?: (enabled: boolean) => void
  timelineCutoff?: SuperTramTimelineCutoff | null
  timelineVisibleStationIds?: ReadonlySet<string> | null
  timelineShowUndatedAtMax?: boolean
  /** Accepted for the shared page props; the camera does not follow openings on this map. */
  timelineFollowAppearing?: boolean
  timelineFollowReserveFloatChrome?: boolean
  liteMode?: boolean
  fitNonce?: number
  dataReady?: boolean
  children?: ReactNode
  /** Admin platform editor: the station being edited, its pins and where to send moves. */
  editingStation?: { latitude: number; longitude: number } | null
  platformPins?: EditorPlatform[]
  onPlatformMove?: (ref: string, at: { lat: number; lng: number }) => void
  platformFocus?: { lat: number; lng: number; nonce: number } | null
  /** Draggable marker for the station itself while editing. */
  stationPin?: { lat: number; lng: number } | null
  onStationMove?: (at: { lat: number; lng: number }) => void
  /** Admin: show live data markers instead of stations. */
  viewMode?: 'stations' | 'markers'
  liveMarkers?: LiveMarker[]
  selectedMarkerId?: string | null
  onMarkerSelect?: (id: string | null) => void
  onMarkerMove?: (id: string, at: { lat: number; lng: number }) => void
  onViewportChange?: (bounds: MarkerBounds, zoom: number) => void
  addMarkerMode?: boolean
  onAddMarkerAt?: (lat: number, lng: number) => void
  onAddMarkerModeChange?: (on: boolean) => void
  /** Admin: outline an area to find junctions in. */
  drawActive?: boolean
  drawVertices?: LatLng[]
  onDrawVertex?: (lat: number, lng: number) => void
  onDrawFinish?: () => void
  onDrawCancel?: () => void
  proposals?: JunctionProposal[]
  onProposalToggle?: (id: number) => void
  /** Admin: drawing the line across the tracks for the selected marker. */
  gateDrawActive?: boolean
  gateFirst?: LatLng | null
  onGatePoint?: (lat: number, lng: number) => void
}

/**
 * The stations map on the same MapLibre, rail map and basemaps as the service
 * pages. Stations are one GeoJSON circle layer, so every pin draws without culling.
 */
export default function StationsTracksMap({
  stations,
  publishedStations,
  pendingNewStationKeys = NO_KEYS,
  networkView,
  selectedStationId,
  onStationSelect,
  onStationClear,
  allowAddStation = false,
  addStationMode = false,
  onAddStationAtLocation,
  onAddStationModeChange,
  timelineCutoff = null,
  timelineVisibleStationIds = null,
  timelineShowUndatedAtMax = true,
  fitNonce = 0,
  dataReady = true,
  children,
  editingStation = null,
  platformPins = NO_PLATFORMS,
  onPlatformMove,
  platformFocus = null,
  stationPin = null,
  onStationMove,
  viewMode = 'stations',
  liveMarkers = NO_MARKERS,
  selectedMarkerId = null,
  onMarkerSelect,
  onMarkerMove,
  onViewportChange,
  addMarkerMode = false,
  onAddMarkerAt,
  onAddMarkerModeChange,
  drawActive = false,
  drawVertices = NO_VERTICES,
  onDrawVertex,
  onDrawFinish,
  onDrawCancel,
  proposals = NO_PROPOSALS,
  onProposalToggle,
  gateDrawActive = false,
  gateFirst = null,
  onGatePoint,
}: StationsTracksMapProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const [zoom, setZoom] = useState(5)
  const [basemap, setBasemap] = useState<TracksBasemap>(storedBasemap)
  const basemapRef = useRef(basemap)
  const [layersOpen, setLayersOpen] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [immersive, setImmersive] = useState(false)
  const [addStationMenu, setAddStationMenu] = useState<MapAddStationContextMenuState | null>(null)
  const stationsRef = useRef<Map<string, Station>>(new Map())
  const dataRef = useRef<GeoJSON.FeatureCollection>(EMPTY)
  const userCameraRef = useRef(false)
  const fitKeyRef = useRef('')
  const handlers = useRef({ onStationSelect, onStationClear, onAddStationAtLocation, onAddStationModeChange, allowAddStation, addStationMode, networkView, viewMode, onMarkerSelect, onMarkerMove, onViewportChange, addMarkerMode, onAddMarkerAt, onAddMarkerModeChange, drawActive, drawVertices, onDrawVertex, onDrawFinish, onProposalToggle, gateDrawActive, onGatePoint })
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map())
  const platformMoveRef = useRef(onPlatformMove)
  const stationMoveRef = useRef(onStationMove)
  const stationMarkerRef = useRef<maplibregl.Marker | null>(null)
  const liveMarkerRef = useRef<maplibregl.Marker | null>(null)
  const liveDataRef = useRef<GeoJSON.FeatureCollection>(EMPTY)
  const drawDataRef = useRef<GeoJSON.FeatureCollection>(EMPTY)
  const drawPointsRef = useRef<GeoJSON.FeatureCollection>(EMPTY)
  const proposalDataRef = useRef<GeoJSON.FeatureCollection>(EMPTY)
  const gateDataRef = useRef<GeoJSON.FeatureCollection>(EMPTY)
  const viewModeRef = useRef(viewMode)
  const viewTimerRef = useRef<number | null>(null)

  useEffect(() => {
    handlers.current = { onStationSelect, onStationClear, onAddStationAtLocation, onAddStationModeChange, allowAddStation, addStationMode, networkView, viewMode, onMarkerSelect, onMarkerMove, onViewportChange, addMarkerMode, onAddMarkerAt, onAddMarkerModeChange, drawActive, drawVertices, onDrawVertex, onDrawFinish, onProposalToggle, gateDrawActive, onGatePoint }
    platformMoveRef.current = onPlatformMove
    stationMoveRef.current = onStationMove
  })

  const { collection, byKey } = useMemo(() => {
    const byKey = new Map<string, Station>()
    const features: GeoJSON.Feature[] = []
    for (const station of stations) {
      if (!isValidStationCoordinate(station.latitude, station.longitude)) continue
      const key = getStationMapKey(station)
      byKey.set(key, station)
      const pending = pendingNewStationKeys.has(key)
      const id = legendCollection(station, networkView)
      const visible =
        timelineCutoff === null || station.sourceCollectionId !== LIGHTRAIL_COLLECTION_ID
          ? true
          : isStationVisibleInTimelineStep(station, {
              cutoff: timelineCutoff,
              visibleStationIds: timelineVisibleStationIds,
              showIncompleteAtMax: timelineShowUndatedAtMax,
            })
      features.push({
        type: 'Feature',
        properties: {
          key,
          visible,
          selected: key === selectedStationId,
          color: pending ? PENDING_NEW_STATION_MAP_COLOR : id ? NETWORK_MAP_COLORS[id] : NETWORK_MAP_FALLBACK_COLOR,
        },
        geometry: { type: 'Point', coordinates: [station.longitude, station.latitude] },
      })
    }
    return { collection: { type: 'FeatureCollection', features } as GeoJSON.FeatureCollection, byKey }
  }, [stations, pendingNewStationKeys, networkView, selectedStationId, timelineCutoff, timelineVisibleStationIds, timelineShowUndatedAtMax])

  useEffect(() => {
    stationsRef.current = byKey
    dataRef.current = collection
    const source = mapRef.current?.getSource('stations') as GeoJSONSource | undefined
    source?.setData(collection)
  }, [collection, byKey])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    ensurePmtiles()
    ensureOrmSmoothProtocol()
    const saved = readView(handlers.current.networkView)
    if (saved) userCameraRef.current = true
    const instance = new maplibregl.Map({
      container,
      style: tracksMapStyle(basemapRef.current, true),
      center: saved ? [saved.lng, saved.lat] : [STATIONS_MAP_EMPTY_CENTER[1], STATIONS_MAP_EMPTY_CENTER[0]],
      zoom: saved ? saved.zoom : 5,
      minZoom: 3,
      maxZoom: OPENRAILWAYMAP_MAX_ZOOM,
      maxCanvasSize: [8192, 8192],
      attributionControl: false,
      fadeDuration: 0,
    })
    mapRef.current = instance
    instance.on('zoom', () => setZoom(instance.getZoom()))

    const addLayers = () => {
      if (instance.getSource('stations')) return
      instance.addSource('stations', { type: 'geojson', data: dataRef.current })
      const mobile = window.matchMedia('(max-width: 639px)').matches
      const shown: maplibregl.FilterSpecification = ['==', ['get', 'visible'], true]
      instance.addLayer({
        id: 'stations-hit',
        type: 'circle',
        source: 'stations',
        filter: shown,
        paint: { 'circle-radius': mobile ? 18 : 12, 'circle-opacity': 0 },
      })
      instance.addLayer({
        id: 'stations-dots',
        type: 'circle',
        source: 'stations',
        filter: shown,
        layout: { 'circle-sort-key': ['case', ['get', 'selected'], 1, 0] },
        paint: {
          'circle-color': ['get', 'color'],
          'circle-radius': ['case', ['get', 'selected'], mobile ? 11 : 10, mobile ? 8 : 7],
          'circle-stroke-width': ['case', ['get', 'selected'], 3, 2],
          'circle-stroke-color': ['case', ['get', 'selected'], SELECTED_MARKER_BORDER_COLOR, '#ffffff'],
          'circle-opacity': 0.95,
        },
      })
    }
    const addLiveLayers = () => {
      if (instance.getSource('live-markers')) return
      instance.addSource('live-markers', { type: 'geojson', data: liveDataRef.current })
      const markersMode = viewModeRef.current === 'markers'
      const layout = { visibility: markersMode ? 'visible' : 'none' } as const
      const notSelected: maplibregl.FilterSpecification = ['!=', ['get', 'selected'], true]
      instance.addLayer({
        id: 'live-hit',
        type: 'circle',
        source: 'live-markers',
        layout,
        filter: notSelected,
        paint: { 'circle-radius': 12, 'circle-opacity': 0 },
      })
      instance.addLayer({
        id: 'live-dots',
        type: 'circle',
        source: 'live-markers',
        layout,
        filter: notSelected,
        paint: {
          'circle-color': ['match', ['get', 'kind'], 'station', '#312783', 'junction', '#f08c00', 'signal', '#e03131', '#868e96'],
          'circle-radius': 6,
          'circle-stroke-width': ['case', ['get', 'changed'], 3, 2],
          'circle-stroke-color': ['case', ['get', 'changed'], '#ffd43b', ['==', ['get', 'source'], 'imported'], '#ffffff', '#51cf66'],
          'circle-opacity': 0.95,
        },
      })
    }
    const addDrawLayers = () => {
      if (instance.getSource('draw-area')) return
      instance.addSource('draw-area', { type: 'geojson', data: drawDataRef.current })
      instance.addSource('draw-points', { type: 'geojson', data: drawPointsRef.current })
      instance.addSource('proposals', { type: 'geojson', data: proposalDataRef.current })
      instance.addSource('gates', { type: 'geojson', data: gateDataRef.current })
      instance.addLayer({ id: 'gate-line', type: 'line', source: 'gates', paint: { 'line-color': '#ff922b', 'line-width': ['case', ['get', 'selected'], 4, 2], 'line-opacity': ['case', ['get', 'selected'], 1, 0.6] } })
      instance.addLayer({ id: 'gate-ends', type: 'circle', source: 'gates', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-width': 2, 'circle-stroke-color': '#ff922b' } })
      instance.addLayer({ id: 'draw-fill', type: 'fill', source: 'draw-area', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#4dabf7', 'fill-opacity': 0.15 } })
      instance.addLayer({ id: 'draw-line', type: 'line', source: 'draw-area', paint: { 'line-color': '#4dabf7', 'line-width': 2, 'line-dasharray': [2, 2] } })
      instance.addLayer({ id: 'draw-points', type: 'circle', source: 'draw-points', paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-width': 2, 'circle-stroke-color': '#1c7ed6' } })
      instance.addLayer({
        id: 'proposal-dots',
        type: 'circle',
        source: 'proposals',
        paint: {
          'circle-radius': 9,
          'circle-color': ['case', ['get', 'checked'], '#2f9e44', '#adb5bd'],
          'circle-stroke-width': ['case', ['get', 'existing'], 3, 2],
          'circle-stroke-color': ['case', ['get', 'existing'], '#ffd43b', '#ffffff'],
        },
      })
    }
    instance.on('style.load', () => {
      addLayers()
      addLiveLayers()
      addDrawLayers()
    })
    if (instance.isStyleLoaded()) {
      addLayers()
      addLiveLayers()
      addDrawLayers()
    }

    instance.on('click', (event) => {
      if (handlers.current.viewMode === 'markers') {
        const current = handlers.current
        if (current.addMarkerMode && current.onAddMarkerAt) {
          current.onAddMarkerAt(event.lngLat.lat, event.lngLat.lng)
          current.onAddMarkerModeChange?.(false)
          return
        }
        if (current.gateDrawActive) {
          current.onGatePoint?.(event.lngLat.lat, event.lngLat.lng)
          return
        }
        if (current.drawActive) {
          const first = current.drawVertices[0]
          if (first && current.drawVertices.length >= 3) {
            const at = instance.project([first[1], first[0]])
            if (Math.hypot(at.x - event.point.x, at.y - event.point.y) <= 12) {
              current.onDrawFinish?.()
              return
            }
          }
          current.onDrawVertex?.(event.lngLat.lat, event.lngLat.lng)
          return
        }
        const proposal = instance.getLayer('proposal-dots')
          ? instance.queryRenderedFeatures(event.point, { layers: ['proposal-dots'] })[0]
          : undefined
        if (proposal) {
          current.onProposalToggle?.(Number(proposal.properties?.id))
          return
        }
        const live = instance.getLayer('live-hit')
          ? instance.queryRenderedFeatures(event.point, { layers: ['live-hit'] })[0]
          : undefined
        current.onMarkerSelect?.(live ? String(live.properties?.id) : null)
        return
      }
      const hit = instance.getLayer('stations-hit')
        ? instance.queryRenderedFeatures(event.point, { layers: ['stations-hit'] })[0]
        : undefined
      const current = handlers.current
      if (current.addStationMode && current.onAddStationAtLocation) {
        current.onAddStationAtLocation(event.lngLat.lat, event.lngLat.lng)
        return
      }
      const station = hit ? stationsRef.current.get(String(hit.properties?.key)) : undefined
      if (station) {
        current.onStationSelect(station)
        return
      }
      current.onStationClear()
      setAddStationMenu(null)
    })
    instance.on('contextmenu', (event) => {
      event.originalEvent.preventDefault()
      const current = handlers.current
      if (!current.allowAddStation || !current.onAddStationAtLocation) return
      setAddStationMenu({
        x: event.originalEvent.clientX,
        y: event.originalEvent.clientY,
        latitude: event.lngLat.lat,
        longitude: event.lngLat.lng,
      })
    })
    instance.on('mousemove', (event) => {
      const markersMode = handlers.current.viewMode === 'markers'
      const layer = markersMode ? 'live-hit' : 'stations-hit'
      if (!instance.getLayer(layer)) return
      const over = instance.queryRenderedFeatures(event.point, { layers: [layer] }).length > 0
      instance.getCanvas().style.cursor = (markersMode ? handlers.current.addMarkerMode || handlers.current.drawActive || handlers.current.gateDrawActive : handlers.current.addStationMode) ? 'crosshair' : over ? 'pointer' : ''
    })
    instance.on('moveend', (event) => {
      if (handlers.current.viewMode === 'markers') {
        if (viewTimerRef.current !== null) window.clearTimeout(viewTimerRef.current)
        viewTimerRef.current = window.setTimeout(() => {
          viewTimerRef.current = null
          const bounds = instance.getBounds()
          handlers.current.onViewportChange?.(
            { west: bounds.getWest(), south: bounds.getSouth(), east: bounds.getEast(), north: bounds.getNorth() },
            instance.getZoom(),
          )
        }, 300)
      }
      if (!(event as { originalEvent?: unknown }).originalEvent) return
      userCameraRef.current = true
      const centre = instance.getCenter()
      writeView(handlers.current.networkView, { lat: centre.lat, lng: centre.lng, zoom: instance.getZoom() })
    })
    setMap(instance)
    const markers = markersRef.current
    return () => {
      if (viewTimerRef.current !== null) window.clearTimeout(viewTimerRef.current)
      liveMarkerRef.current?.remove()
      liveMarkerRef.current = null
      stationMarkerRef.current?.remove()
      stationMarkerRef.current = null
      markers.forEach((marker) => marker.remove())
      markers.clear()
      instance.remove()
      mapRef.current = null
      setMap(null)
    }
  }, [])

  useEffect(() => {
    basemapRef.current = basemap
    mapRef.current?.setStyle(tracksMapStyle(basemap, true))
  }, [basemap])

  // Fit the network once its pins are ready; a network tab press (fitNonce) refits.
  useEffect(() => {
    const instance = mapRef.current
    if (!instance || !dataReady || editingStation || viewMode === 'markers') return
    const key = `${networkView}:${fitNonce}`
    if (fitKeyRef.current === key) return
    if (fitKeyRef.current && fitKeyRef.current.split(':')[0] === networkView && fitKeyRef.current !== key) {
      userCameraRef.current = false
      writeView(networkView, null)
    }
    if (userCameraRef.current && !fitKeyRef.current) {
      fitKeyRef.current = key
      return
    }
    const points = publishedStations.filter((station) => isValidStationCoordinate(station.latitude, station.longitude))
    if (!points.length) return
    fitKeyRef.current = key
    userCameraRef.current = false
    if (points.length === 1) {
      instance.jumpTo({ center: [points[0].longitude, points[0].latitude], zoom: STATIONS_MAP_SINGLE_STATION_ZOOM })
      return
    }
    const bounds = new maplibregl.LngLatBounds()
    points.forEach((station) => bounds.extend([station.longitude, station.latitude]))
    instance.fitBounds(bounds, { padding: { top: 60, left: 60, right: 60, bottom: 40 }, maxZoom: STATIONS_MAP_FIT_MAX_ZOOM, duration: 0 })
  }, [map, dataReady, publishedStations, networkView, fitNonce, editingStation, viewMode])

  // A station picked from the list or search comes into view.
  useEffect(() => {
    const instance = mapRef.current
    if (!instance || !selectedStationId) return
    const station = stationsRef.current.get(selectedStationId)
    if (!station) return
    if (!instance.getBounds().contains([station.longitude, station.latitude])) {
      instance.easeTo({ center: [station.longitude, station.latitude], zoom: Math.max(instance.getZoom(), 11) })
    }
  }, [selectedStationId, map])

  // Editing a station's platforms: close up on it.
  const editLat = editingStation?.latitude
  const editLng = editingStation?.longitude
  useEffect(() => {
    const instance = mapRef.current
    if (!instance || editLat == null || editLng == null) return
    instance.flyTo({ center: [editLng, editLat], zoom: Math.max(instance.getZoom(), 17), duration: 600 })
  }, [map, editLat, editLng])

  useEffect(() => {
    const instance = mapRef.current
    if (!instance || !platformFocus) return
    instance.flyTo({ center: [platformFocus.lng, platformFocus.lat], zoom: Math.max(instance.getZoom(), 18), duration: 500 })
  }, [platformFocus])

  const liveCollection = useMemo(
    () =>
      ({
        type: 'FeatureCollection',
        features: liveMarkers.map((marker) => ({
          type: 'Feature',
          properties: {
            id: marker.id,
            kind: marker.kind,
            source: marker.source,
            changed: Boolean(marker.changed),
            selected: marker.id === selectedMarkerId,
          },
          geometry: { type: 'Point', coordinates: [marker.lng, marker.lat] },
        })),
      }) as GeoJSON.FeatureCollection,
    [liveMarkers, selectedMarkerId],
  )
  useEffect(() => {
    const ring = drawVertices.map(([lat, lng]) => [lng, lat])
    const shape: GeoJSON.Feature[] =
      ring.length >= 3
        ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] } }]
        : ring.length === 2
          ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ring } }]
          : []
    drawDataRef.current = { type: 'FeatureCollection', features: shape }
    drawPointsRef.current = {
      type: 'FeatureCollection',
      features: ring.map((coordinates) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates } })),
    }
    ;(mapRef.current?.getSource('draw-area') as GeoJSONSource | undefined)?.setData(drawDataRef.current)
    ;(mapRef.current?.getSource('draw-points') as GeoJSONSource | undefined)?.setData(drawPointsRef.current)
  }, [drawVertices, map])

  useEffect(() => {
    proposalDataRef.current = {
      type: 'FeatureCollection',
      features: proposals.map((item) => ({
        type: 'Feature',
        properties: { id: item.id, checked: item.checked, existing: Boolean(item.existing) },
        geometry: { type: 'Point', coordinates: [item.lng, item.lat] },
      })),
    }
    ;(mapRef.current?.getSource('proposals') as GeoJSONSource | undefined)?.setData(proposalDataRef.current)
  }, [proposals, map])

  useEffect(() => {
    const instance = mapRef.current
    if (!instance || !drawActive) return
    instance.doubleClickZoom.disable()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDrawCancel?.()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      instance.doubleClickZoom.enable()
    }
  }, [map, drawActive, onDrawCancel])

  useEffect(() => {
    const features: GeoJSON.Feature[] = []
    for (const marker of liveMarkers) {
      if (!marker.gate) continue
      const [a, b] = marker.gate
      features.push({
        type: 'Feature',
        properties: { selected: marker.id === selectedMarkerId },
        geometry: { type: 'LineString', coordinates: [[a[1], a[0]], [b[1], b[0]]] },
      })
    }
    if (gateFirst) {
      features.push({
        type: 'Feature',
        properties: { selected: true },
        geometry: { type: 'Point', coordinates: [gateFirst[1], gateFirst[0]] },
      })
    }
    gateDataRef.current = { type: 'FeatureCollection', features }
    ;(mapRef.current?.getSource('gates') as GeoJSONSource | undefined)?.setData(gateDataRef.current)
  }, [liveMarkers, selectedMarkerId, gateFirst, map])

  useEffect(() => {
    liveDataRef.current = liveCollection
    const source = mapRef.current?.getSource('live-markers') as GeoJSONSource | undefined
    source?.setData(liveCollection)
  }, [liveCollection, map])

  useEffect(() => {
    viewModeRef.current = viewMode
    const instance = mapRef.current
    if (!instance) return
    const showStations = viewMode === 'stations'
    const apply = () => {
      for (const id of ['stations-hit', 'stations-dots']) {
        if (instance.getLayer(id)) instance.setLayoutProperty(id, 'visibility', showStations ? 'visible' : 'none')
      }
      for (const id of ['live-hit', 'live-dots']) {
        if (instance.getLayer(id)) instance.setLayoutProperty(id, 'visibility', showStations ? 'none' : 'visible')
      }
    }
    apply()
    if (!showStations) {
      const bounds = instance.getBounds()
      handlers.current.onViewportChange?.(
        { west: bounds.getWest(), south: bounds.getSouth(), east: bounds.getEast(), north: bounds.getNorth() },
        instance.getZoom(),
      )
    }
  }, [viewMode, map])

  // The selected live marker is the draggable one.
  const selectedLive = liveMarkers.find((marker) => marker.id === selectedMarkerId) ?? null
  const liveLat = selectedLive?.lat
  const liveLng = selectedLive?.lng
  useEffect(() => {
    const instance = mapRef.current
    if (!instance) return
    if (viewMode !== 'markers' || !selectedMarkerId || liveLat == null || liveLng == null) {
      liveMarkerRef.current?.remove()
      liveMarkerRef.current = null
      return
    }
    const existing = liveMarkerRef.current
    if (existing) {
      existing.setLngLat([liveLng, liveLat])
      return
    }
    const element = document.createElement('div')
    element.className = 'live-marker-pin'
    const marker = new maplibregl.Marker({ element, draggable: true }).setLngLat([liveLng, liveLat]).addTo(instance)
    marker.on('dragend', () => {
      const at = marker.getLngLat()
      handlers.current.onMarkerMove?.(selectedMarkerId, { lat: at.lat, lng: at.lng })
    })
    liveMarkerRef.current = marker
  }, [map, viewMode, selectedMarkerId, liveLat, liveLng])

  useEffect(() => {
    const instance = mapRef.current
    if (!instance) return
    const pins = editingStation ? platformPins : []
    const live = new Set(pins.map((pin) => pin.ref))
    markersRef.current.forEach((marker, ref) => {
      if (live.has(ref)) return
      marker.remove()
      markersRef.current.delete(ref)
    })
    for (const pin of pins) {
      const existing = markersRef.current.get(pin.ref)
      if (existing) {
        existing.setLngLat([pin.lng, pin.lat])
        continue
      }
      const element = document.createElement('div')
      element.className = 'station-platform-editor__pin'
      element.textContent = pin.ref
      const marker = new maplibregl.Marker({ element, draggable: true }).setLngLat([pin.lng, pin.lat]).addTo(instance)
      marker.on('dragend', () => {
        const at = marker.getLngLat()
        platformMoveRef.current?.(pin.ref, { lat: at.lat, lng: at.lng })
      })
      markersRef.current.set(pin.ref, marker)
    }
  }, [map, platformPins, editingStation])

  const pinLat = stationPin?.lat
  const pinLng = stationPin?.lng
  useEffect(() => {
    const instance = mapRef.current
    if (!instance) return
    if (!editingStation || pinLat == null || pinLng == null) {
      stationMarkerRef.current?.remove()
      stationMarkerRef.current = null
      return
    }
    const existing = stationMarkerRef.current
    if (existing) {
      existing.setLngLat([pinLng, pinLat])
      return
    }
    const element = document.createElement('div')
    element.className = 'station-platform-editor__station-pin'
    element.textContent = 'S'
    element.title = 'Station marker'
    const marker = new maplibregl.Marker({ element, draggable: true }).setLngLat([pinLng, pinLat]).addTo(instance)
    marker.on('dragend', () => {
      const at = marker.getLngLat()
      stationMoveRef.current?.({ lat: at.lat, lng: at.lng })
    })
    stationMarkerRef.current = marker
  }, [map, editingStation, pinLat, pinLng])

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === stageRef.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  useEffect(() => {
    mapRef.current?.resize()
  }, [fullscreen, immersive])

  const toggleFullscreen = () => {
    const stage = stageRef.current
    if (!stage) return
    if (document.fullscreenElement === stage || immersive) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
      setImmersive(false)
      return
    }
    if (typeof stage.requestFullscreen !== 'function') {
      setImmersive(true)
      return
    }
    void stage.requestFullscreen().catch(() => setImmersive(true))
  }

  const askLocation = () => {
    if (!mapRef.current || !navigator.geolocation) return
    navigator.geolocation.getCurrentPosition(
      (position) => {
        mapRef.current?.flyTo({
          center: [position.coords.longitude, position.coords.latitude],
          zoom: Math.max(mapRef.current.getZoom(), 13),
        })
      },
      () => {
        /* A refusal leaves the map where it is. */
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    )
  }

  useEffect(() => {
    if (!addMarkerMode) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') handlers.current.onAddMarkerModeChange?.(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [addMarkerMode])

  useEffect(() => {
    if (!addStationMode) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') handlers.current.onAddStationModeChange?.(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [addStationMode])

  const legend = useMemo(() => {
    if (networkView !== 'all') return []
    const seen = new Set<NetworkCollectionId>()
    for (const station of stations) {
      const id = legendCollection(station, networkView)
      if (id) seen.add(id)
    }
    return [...seen]
  }, [stations, networkView])

  return (
    <div
      className={[
        'stations-osm-map',
        addStationMode ? 'stations-osm-map--add-station-mode' : '',
        allowAddStation ? 'stations-osm-map--admin-add' : '',
      ].filter(Boolean).join(' ')}
    >
      <div
        ref={stageRef}
        className={immersive ? 'stations-osm-map__stage station-platform-editor--immersive' : 'stations-osm-map__stage'}
      >
        <div ref={containerRef} className="stations-osm-map__canvas svc-journey-map__canvas--tracks" aria-label="Map" />
        {addStationMode ? (
          <p className="stations-osm-map__add-mode-hint" role="status">Click the map to add a station · Esc to exit</p>
        ) : null}
        {allowAddStation && !addStationMode ? (
          <MapAddStationContextMenu
            menu={addStationMenu}
            onClose={() => setAddStationMenu(null)}
            onAddStation={(latitude, longitude) => onAddStationAtLocation?.(latitude, longitude)}
          />
        ) : null}
        {legend.length > 0 ? (
          <ul className="stations-osm-map__legend" aria-label="Map marker colours">
            {legend.map((id) => (
              <li key={id} className="stations-osm-map__legend-item">
                <span className="stations-osm-map__legend-dot" style={{ backgroundColor: NETWORK_MAP_COLORS[id] }} aria-hidden="true" />
                <span className="stations-osm-map__legend-label">{NETWORK_LABELS[id]}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {children ? <MapSelectedCardDock stageRef={stageRef}>{children}</MapSelectedCardDock> : null}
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
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className="svc-journey-map__layer-swatch" src={`/map-styles/${item.id}.jpg`} alt="" />
                    {item.label}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </SidePane>
        {map
          ? createPortal(
              <>
                <div className="map-zoom-control">
                  <BUTCircleButton
                    type="button"
                    ariaLabel="Zoom in"
                    icon={<Plus size={16} weight="bold" aria-hidden />}
                    disabled={zoom >= map.getMaxZoom()}
                    onClick={() => map.zoomIn()}
                  />
                  <BUTCircleButton
                    type="button"
                    ariaLabel="Zoom out"
                    icon={<Minus size={16} weight="bold" aria-hidden />}
                    disabled={zoom <= map.getMinZoom()}
                    onClick={() => map.zoomOut()}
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
                <div className="map-user-location">
                  <BUTCircleButton
                    type="button"
                    ariaLabel="Show my location"
                    icon={<NavigationArrow size={16} weight="bold" aria-hidden />}
                    onClick={askLocation}
                  />
                </div>
                <div className="svc-journey-map__fullscreen">
                  <BUTCircleButton
                    type="button"
                    ariaLabel={fullscreen || immersive ? 'Exit full screen' : 'Full screen'}
                    icon={fullscreen || immersive ? <CornersIn size={16} weight="bold" aria-hidden /> : <CornersOut size={16} weight="bold" aria-hidden />}
                    onClick={toggleFullscreen}
                  />
                </div>
              </>,
              map.getContainer(),
            )
          : null}
      </div>
    </div>
  )
}
