'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CornersIn, CornersOut, Minus, NavigationArrow, Plus, Stack } from '@phosphor-icons/react'
import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { BUTCircleButton } from '../buttons'
import { SidePane } from '../darwin/SidePane/SidePane'
import { ensurePmtiles } from '../../utils/pmtilesProtocol'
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
import { linkedVertices, snapToTracks, snapWithin, metresPerPixel, type LinkedVertex } from '../../utils/trackSnap'
import { adminIdToken } from '../../utils/adminIdToken'
import { attachRailLayers, invalidateTrackOverrides, refreshTrackOverrides, setTrackOverridesVisible } from '../../utils/trackOverridesOverlay'
import { setOurRailVisible } from '../../utils/ourRail'
import { tracksRailInk } from '../../utils/tracksDarkStyle'
import { ensureOrmSmoothProtocol } from '../../utils/ormSmoothTiles'
import {
  canonicalTracksBasemap,
  OPENRAILWAYMAP_MAX_ZOOM,
  TRACKS_ADMIN_BASEMAP_GROUP,
  TRACKS_BASEMAP_GROUPS,
  TRACKS_RAIL_CREDIT,
  tracksBasemapCredit,
  tracksMapStyle,
  type TracksBasemap,
} from '../../utils/tracksDarkStyle'
import type { EditorPlatform } from '../../hooks/useStationPlatformEditor'
import type { LiveMarker, MarkerBounds } from '../../hooks/useLiveMarkers'
import type { TrackLine, TrackPoint, TrackTool } from '../../hooks/useTrackEditor'
type LatLng = [number, number]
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
const NO_DRAFT: LatLng[] = []
const NO_TRACKS: TrackLine[] = []
const NO_TRACK_DRAFT: TrackPoint[] = []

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
  /** Station editors: offer the Google satellite style. It is never saved as the shared choice. */
  allowGoogleBasemap?: boolean
  /** Admin: show live data markers instead of stations. */
  viewMode?: 'stations' | 'markers' | 'track'
  liveMarkers?: LiveMarker[]
  selectedMarkerId?: string | null
  onMarkerSelect?: (id: string | null) => void
  onMarkerMove?: (id: string, at: { lat: number; lng: number }) => void
  onViewportChange?: (bounds: MarkerBounds, zoom: number) => void
  addMarkerMode?: boolean
  onAddMarkerAt?: (lat: number, lng: number) => void
  onAddMarkerModeChange?: (on: boolean) => void
  /** Admin: our own rail geometry. */
  trackLines?: TrackLine[]
  selectedTrackId?: string | null
  onTrackSelect?: (id: string | null) => void
  onTrackPoints?: (id: string, points: TrackPoint[]) => void
  /** Points on other lines that join the dragged point and move with it. */
  onTrackLinkedMove?: (moves: Array<{ id: string; index: number; point: TrackPoint }>) => void
  trackDrawActive?: boolean
  trackTool?: TrackTool
  onTrackDraftMove?: (index: number, point: TrackPoint) => void
  onTrackDraftRemove?: (index: number) => void
  trackDraft?: TrackPoint[]
  onTrackDrawPoint?: (lat: number, lng: number) => void
  /** Admin: placing the points a train through the selected junction runs through. */
  viaDrawActive?: boolean
  viaDraft?: LatLng[]
  onViaPoint?: (lat: number, lng: number) => void
  onViaPointMove?: (index: number, at: { lat: number; lng: number }) => void
  /** Admin: drawing the line across the tracks for the selected marker. */
  gateDrawActive?: boolean
  gateDraft?: LatLng[]
  onGatePoint?: (lat: number, lng: number) => void
  /** Admin: a point on the selected marker's line was dragged. */
  onGatePointMove?: (index: number, at: { lat: number; lng: number }) => void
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
  allowGoogleBasemap = false,
  viewMode = 'stations',
  liveMarkers = NO_MARKERS,
  selectedMarkerId = null,
  onMarkerSelect,
  onMarkerMove,
  onViewportChange,
  addMarkerMode = false,
  onAddMarkerAt,
  onAddMarkerModeChange,
  trackLines = NO_TRACKS,
  selectedTrackId = null,
  onTrackSelect,
  onTrackPoints,
  onTrackLinkedMove,
  trackDrawActive = false,
  trackTool = 'move',
  onTrackDraftMove,
  onTrackDraftRemove,
  trackDraft = NO_TRACK_DRAFT,
  onTrackDrawPoint,
  viaDrawActive = false,
  viaDraft = NO_DRAFT,
  onViaPoint,
  onViaPointMove,
  gateDrawActive = false,
  gateDraft = NO_DRAFT,
  onGatePoint,
  onGatePointMove,
}: StationsTracksMapProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const [zoom, setZoom] = useState(5)
  const [basemap, setBasemap] = useState<TracksBasemap>(storedBasemap)
  const shownBasemap: TracksBasemap = basemap === 'google' && !allowGoogleBasemap ? 'detailed' : basemap
  const basemapRef = useRef(shownBasemap)
  const googleTokenRef = useRef('')
  const [googleNote, setGoogleNote] = useState('')
  const appliedBasemapRef = useRef(shownBasemap)
  const [layersOpen, setLayersOpen] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [immersive, setImmersive] = useState(false)
  const [addStationMenu, setAddStationMenu] = useState<MapAddStationContextMenuState | null>(null)
  const stationsRef = useRef<Map<string, Station>>(new Map())
  const dataRef = useRef<GeoJSON.FeatureCollection>(EMPTY)
  const userCameraRef = useRef(false)
  const fitKeyRef = useRef('')
  const handlers = useRef({ onStationSelect, onStationClear, onAddStationAtLocation, onAddStationModeChange, allowAddStation, addStationMode, networkView, viewMode, onMarkerSelect, onMarkerMove, onViewportChange, addMarkerMode, onAddMarkerAt, onAddMarkerModeChange, gateDrawActive, onGatePoint, onGatePointMove, viaDrawActive, onViaPoint, onViaPointMove, onTrackSelect, onTrackPoints, onTrackLinkedMove, trackDrawActive, onTrackDrawPoint, trackTool, selectedTrackId })
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map())
  const platformMoveRef = useRef(onPlatformMove)
  const stationMoveRef = useRef(onStationMove)
  const stationMarkerRef = useRef<maplibregl.Marker | null>(null)
  const liveMarkerRef = useRef<maplibregl.Marker | null>(null)
  const gateHandlesRef = useRef<maplibregl.Marker[]>([])
  const trackHandlesRef = useRef<maplibregl.Marker[]>([])
  const trackHandlesLive = useRef<maplibregl.Marker[]>([])
  const selectedPointsRef = useRef<TrackPoint[] | null>(null)
  const trackDataRef = useRef<GeoJSON.FeatureCollection>(EMPTY)
  const trackLinesRef = useRef<TrackLine[]>(NO_TRACKS)
  const shiftDownRef = useRef(false)
  const snapHintRef = useRef<GeoJSON.FeatureCollection>(EMPTY)
  const liveDataRef = useRef<GeoJSON.FeatureCollection>(EMPTY)
  const gateDataRef = useRef<GeoJSON.FeatureCollection>(EMPTY)
  const viaDataRef = useRef<GeoJSON.FeatureCollection>(EMPTY)
  const viaHandlesRef = useRef<maplibregl.Marker[]>([])
  const viewModeRef = useRef(viewMode)
  const viewTimerRef = useRef<number | null>(null)

  useEffect(() => {
    handlers.current = { onStationSelect, onStationClear, onAddStationAtLocation, onAddStationModeChange, allowAddStation, addStationMode, networkView, viewMode, onMarkerSelect, onMarkerMove, onViewportChange, addMarkerMode, onAddMarkerAt, onAddMarkerModeChange, gateDrawActive, onGatePoint, onGatePointMove, viaDrawActive, onViaPoint, onViaPointMove, onTrackSelect, onTrackPoints, onTrackLinkedMove, trackDrawActive, onTrackDrawPoint, trackTool, selectedTrackId }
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
      // Google tiles come through our server, which only serves them to a signed-in station editor.
      transformRequest: (url) =>
        url.includes('/api/google-satellite/') && googleTokenRef.current
          ? { url, headers: { Authorization: `Bearer ${googleTokenRef.current}` } }
          : { url },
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
    const addTrackLayers = () => {
      if (instance.getSource('track-lines')) return
      instance.addSource('track-lines', { type: 'geojson', data: trackDataRef.current })
      instance.addSource('track-snap', { type: 'geojson', data: snapHintRef.current })
      const layout = { visibility: viewModeRef.current === 'track' ? 'visible' : 'none' } as const
      instance.addLayer({ id: 'track-hit', type: 'line', source: 'track-lines', layout, paint: { 'line-width': 16, 'line-opacity': 0 } })
      instance.addLayer({
        id: 'track-line',
        type: 'line',
        source: 'track-lines',
        layout,
        paint: {
          'line-color': ['match', ['get', 'source'], 'edited', '#ff922b', 'added', '#51cf66', 'hidden', '#fa5252', 'draft', '#ffd43b', '#22b8cf'],
          'line-width': ['case', ['get', 'selected'], 5, 3],
          'line-opacity': ['case', ['get', 'selected'], 1, 0.85],
          'line-dasharray': ['case', ['==', ['get', 'source'], 'hidden'], ['literal', [2, 2]], ['literal', [1, 0]]],
        },
      })
      instance.addLayer({
        id: 'track-snap',
        type: 'circle',
        source: 'track-snap',
        layout,
        paint: { 'circle-radius': 9, 'circle-color': 'rgba(255,255,255,0.15)', 'circle-stroke-width': 2, 'circle-stroke-color': '#ffd43b' },
      })
    }
    const addGateLayers = () => {
      if (instance.getSource('gates')) return
      instance.addSource('gates', { type: 'geojson', data: gateDataRef.current })
      instance.addSource('via', { type: 'geojson', data: viaDataRef.current })
      instance.addLayer({ id: 'via-line', type: 'line', source: 'via', paint: { 'line-color': '#e599f7', 'line-width': 3, 'line-dasharray': [2, 1.5] } })
      instance.addLayer({ id: 'gate-line', type: 'line', source: 'gates', paint: { 'line-color': '#ff922b', 'line-width': ['case', ['get', 'selected'], 4, 2], 'line-opacity': ['case', ['get', 'selected'], 1, 0.6] } })
      instance.addLayer({ id: 'gate-ends', type: 'circle', source: 'gates', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-width': 2, 'circle-stroke-color': '#ff922b' } })
    }
    // The shared overlay goes in first, under everything the editors draw.
    const addOverlays = () => attachRailLayers(instance, tracksRailInk(basemapRef.current), viewModeRef.current !== 'track')
    instance.on('style.load', () => {
      addOverlays()
      addLayers()
      addLiveLayers()
      addGateLayers()
      addTrackLayers()
    })
    if (instance.isStyleLoaded()) {
      addOverlays()
      addLayers()
      addLiveLayers()
      addGateLayers()
      addTrackLayers()
    }

    instance.on('click', (event) => {
      if (handlers.current.viewMode === 'track') {
        const current = handlers.current
        if (current.trackDrawActive) {
          const free = Boolean((event.originalEvent as MouseEvent | undefined)?.shiftKey)
          const snapped = free
            ? null
            : snapToTracks({ lat: event.lngLat.lat, lng: event.lngLat.lng }, trackLinesRef.current, instance.getZoom())
          current.onTrackDrawPoint?.(snapped?.lat ?? event.lngLat.lat, snapped?.lng ?? event.lngLat.lng)
          return
        }
        // With the Add point tool a click on the selected line puts a point there.
        if (current.trackTool === 'add' && current.selectedTrackId) {
          const own = trackLinesRef.current.find((line) => line.id === current.selectedTrackId)
          if (own) {
            const tolM = 24 * metresPerPixel(event.lngLat.lat, instance.getZoom())
            const hitOwn = snapWithin({ lat: event.lngLat.lat, lng: event.lngLat.lng }, [own], tolM)
            if (hitOwn && hitOwn.kind === 'edge') {
              current.onTrackPoints?.(own.id, [...own.points.slice(0, hitOwn.index + 1), [hitOwn.lat, hitOwn.lng], ...own.points.slice(hitOwn.index + 1)])
            }
          }
          return
        }
        if (current.trackTool === 'remove' && current.selectedTrackId) return
        const hit = instance.getLayer('track-hit')
          ? instance.queryRenderedFeatures(event.point, { layers: ['track-hit'] })[0]
          : undefined
        current.onTrackSelect?.(hit ? String(hit.properties?.id) : null)
        return
      }
      if (handlers.current.viewMode === 'markers') {
        const current = handlers.current
        if (current.addMarkerMode && current.onAddMarkerAt) {
          current.onAddMarkerAt(event.lngLat.lat, event.lngLat.lng)
          current.onAddMarkerModeChange?.(false)
          return
        }
        if (current.viaDrawActive) {
          current.onViaPoint?.(event.lngLat.lat, event.lngLat.lng)
          return
        }
        if (current.gateDrawActive) {
          current.onGatePoint?.(event.lngLat.lat, event.lngLat.lng)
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
      if (handlers.current.viewMode === 'track') {
        const hintSource = instance.getSource('track-snap') as GeoJSONSource | undefined
        if (hintSource) {
          const free = Boolean((event.originalEvent as MouseEvent | undefined)?.shiftKey)
          const snapped =
            handlers.current.trackDrawActive && !free
              ? snapToTracks({ lat: event.lngLat.lat, lng: event.lngLat.lng }, trackLinesRef.current, instance.getZoom())
              : null
          snapHintRef.current = {
            type: 'FeatureCollection',
            features: snapped ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [snapped.lng, snapped.lat] } }] : [],
          }
          hintSource.setData(snapHintRef.current)
        }
        if (!instance.getLayer('track-hit')) return
        const onLine = instance.queryRenderedFeatures(event.point, { layers: ['track-hit'] }).length > 0
        instance.getCanvas().style.cursor = handlers.current.trackDrawActive || handlers.current.trackTool === 'add' ? 'crosshair' : onLine ? 'pointer' : ''
        return
      }
      const markersMode = handlers.current.viewMode === 'markers'
      const layer = markersMode ? 'live-hit' : 'stations-hit'
      if (!instance.getLayer(layer)) return
      const over = instance.queryRenderedFeatures(event.point, { layers: [layer] }).length > 0
      instance.getCanvas().style.cursor = (markersMode ? handlers.current.addMarkerMode || handlers.current.gateDrawActive || handlers.current.viaDrawActive : handlers.current.addStationMode) ? 'crosshair' : over ? 'pointer' : ''
    })
    instance.on('moveend', (event) => {
      if (handlers.current.viewMode !== 'stations') {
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
      viaHandlesRef.current.forEach((handle) => handle.remove())
      viaHandlesRef.current = []
      trackHandlesRef.current.forEach((handle) => handle.remove())
      trackHandlesRef.current = []
      trackHandlesLive.current.forEach((handle) => handle.remove())
      trackHandlesLive.current = []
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

  // The map starts on this style, so it is only set again when the choice changes.
  useEffect(() => {
    basemapRef.current = shownBasemap
    if (appliedBasemapRef.current === shownBasemap) return
    appliedBasemapRef.current = shownBasemap
    mapRef.current?.setStyle(tracksMapStyle(shownBasemap, true))
  }, [shownBasemap])

  // The editor's sign-in token for the Google tile requests, kept fresh.
  useEffect(() => {
    if (!allowGoogleBasemap) return
    let cancelled = false
    const refresh = () => {
      void adminIdToken().then((token) => {
        if (!cancelled) googleTokenRef.current = token
      })
    }
    refresh()
    const timer = window.setInterval(refresh, 20 * 60 * 1000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [allowGoogleBasemap])

  // Fit the network once its pins are ready; a network tab press (fitNonce) refits.
  useEffect(() => {
    const instance = mapRef.current
    if (!instance || !dataReady || editingStation || viewMode !== 'stations') return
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
    trackLinesRef.current = trackLines
  }, [trackLines])

  useEffect(() => {
    if (trackDrawActive) return
    snapHintRef.current = EMPTY
    ;(mapRef.current?.getSource('track-snap') as GeoJSONSource | undefined)?.setData(EMPTY)
  }, [map, trackDrawActive])

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.key === 'Shift') shiftDownRef.current = true
    }
    const up = (event: KeyboardEvent) => {
      if (event.key === 'Shift') shiftDownRef.current = false
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  useEffect(() => {
    const features: GeoJSON.Feature[] = []
    for (const line of trackLines) {
      features.push({
        type: 'Feature',
        properties: { id: line.id, source: line.hidden && line.source !== 'hidden' ? 'hidden' : line.source, selected: line.id === selectedTrackId },
        geometry: { type: 'LineString', coordinates: line.points.map(([lat, lng]) => [lng, lat]) },
      })
    }
    if (trackDraft.length >= 2) {
      features.push({
        type: 'Feature',
        properties: { id: 'draft', source: 'draft', selected: true },
        geometry: { type: 'LineString', coordinates: trackDraft.map(([lat, lng]) => [lng, lat]) },
      })
    }
    trackDataRef.current = { type: 'FeatureCollection', features }
    ;(mapRef.current?.getSource('track-lines') as GeoJSONSource | undefined)?.setData(trackDataRef.current)
  }, [trackLines, selectedTrackId, trackDraft, map])

  // Points being drawn show as dots until the line is finished. A dot that is being dragged is
  // moved in place, never rebuilt, or the drag would end under the mouse.
  useEffect(() => {
    const instance = mapRef.current
    const handles = trackHandlesRef.current
    if (!instance || viewMode !== 'track' || !trackDrawActive) {
      handles.forEach((handle) => handle.remove())
      trackHandlesRef.current = []
      return
    }
    if (handles.length === trackDraft.length) {
      handles.forEach((handle, index) => {
        const current = handle.getLngLat()
        const [lat, lng] = trackDraft[index]
        if (Math.abs(current.lat - lat) > 1e-9 || Math.abs(current.lng - lng) > 1e-9) handle.setLngLat([lng, lat])
      })
      return
    }
    handles.forEach((handle) => handle.remove())
    trackHandlesRef.current = trackDraft.map(([lat, lng], index) => {
      const element = document.createElement('div')
      element.className = 'track-vertex'
      const handle = new maplibregl.Marker({ element, draggable: true }).setLngLat([lng, lat]).addTo(instance)
      const report = () => {
        const dropped = handle.getLngLat()
        const snapped = shiftDownRef.current
          ? null
          : snapToTracks({ lat: dropped.lat, lng: dropped.lng }, trackLinesRef.current, instance.getZoom())
        const at = snapped ?? { lat: dropped.lat, lng: dropped.lng }
        if (snapped) handle.setLngLat([snapped.lng, snapped.lat])
        onTrackDraftMove?.(index, [at.lat, at.lng])
      }
      handle.on('drag', report)
      handle.on('dragend', report)
      element.addEventListener('contextmenu', (event) => {
        event.preventDefault()
        onTrackDraftRemove?.(index)
      })
      return handle
    })
  }, [map, viewMode, trackDrawActive, trackDraft, onTrackDraftMove, onTrackDraftRemove])

  // The selected line's points are handles, and the small dots between them add a point.
  const selectedTrack = trackLines.find((line) => line.id === selectedTrackId) ?? null
  const selectedPoints = selectedTrack?.points ?? null
  useEffect(() => {
    selectedPointsRef.current = selectedPoints
    const instance = mapRef.current
    const live = trackHandlesLive.current
    const clear = () => {
      live.forEach((handle) => handle.remove())
      trackHandlesLive.current = []
    }
    if (!instance || viewMode !== 'track' || trackDrawActive || !selectedTrackId || !selectedPoints || selectedPoints.length > 400) {
      clear()
      return
    }
    // Same number of points: only the positions moved.
    const expected = selectedPoints.length + (selectedPoints.length - 1)
    if (live.length === expected) {
      selectedPoints.forEach((point, index) => live[index * 2].setLngLat([point[1], point[0]]))
      for (let i = 0; i < selectedPoints.length - 1; i++) {
        live[i * 2 + 1].setLngLat([(selectedPoints[i][1] + selectedPoints[i + 1][1]) / 2, (selectedPoints[i][0] + selectedPoints[i + 1][0]) / 2])
      }
      return
    }
    clear()
    const markers: maplibregl.Marker[] = []
    const emit = (points: TrackPoint[]) => onTrackPoints?.(selectedTrackId, points)
    selectedPoints.forEach((point, index) => {
      const element = document.createElement('div')
      element.className = 'track-vertex'
      const handle = new maplibregl.Marker({ element, draggable: true }).setLngLat([point[1], point[0]]).addTo(instance)
      // Points on other lines that sit on this one move with it, or the track splits into sections.
      let joined: LinkedVertex[] = []
      const report = () => {
        const dropped = handle.getLngLat()
        // A point dragged near other track lands on it, so a new end joins an old line. Hold Shift to move freely.
        const skip = new Set([selectedTrackId, ...joined.map((link) => link.id)])
        const snapped = shiftDownRef.current
          ? null
          : snapToTracks({ lat: dropped.lat, lng: dropped.lng }, trackLinesRef.current, instance.getZoom(), skip)
        const at = snapped ?? { lat: dropped.lat, lng: dropped.lng }
        if (snapped) handle.setLngLat([snapped.lng, snapped.lat])
        const next = (selectedPointsRef.current ?? selectedPoints).map((p) => [...p] as TrackPoint)
        next[index] = [at.lat, at.lng]
        emit(next)
        if (joined.length) {
          handlers.current.onTrackLinkedMove?.(joined.map((link) => ({ ...link, point: [at.lat, at.lng] as TrackPoint })))
        }
      }
      handle.on('drag', report)
      handle.on('dragend', report)
      let dragged = false
      handle.on('dragstart', () => {
        dragged = true
        const start = (selectedPointsRef.current ?? selectedPoints)[index]
        joined = start ? linkedVertices(start, trackLinesRef.current, selectedTrackId) : []
      })
      const removeThis = () => {
        const current = selectedPointsRef.current ?? selectedPoints
        if (current.length <= 2) return
        emit(current.filter((_, i) => i !== index))
      }
      element.addEventListener('contextmenu', (event) => {
        event.preventDefault()
        removeThis()
      })
      // With the Remove point tool a click on a point removes it. A drag does not.
      element.addEventListener('click', (event) => {
        event.stopPropagation()
        if (dragged) {
          dragged = false
          return
        }
        if (handlers.current.trackTool === 'remove') removeThis()
      })
      markers.push(handle)
      if (index < selectedPoints.length - 1) {
        const mid = document.createElement('div')
        mid.className = 'track-mid'
        mid.title = 'Click to add a point here'
        mid.addEventListener('mousedown', (event) => event.stopPropagation())
        mid.addEventListener('touchstart', (event) => event.stopPropagation(), { passive: true })
        const next = selectedPoints[index + 1]
        const middle = new maplibregl.Marker({ element: mid }).setLngLat([(point[1] + next[1]) / 2, (point[0] + next[0]) / 2]).addTo(instance)
        mid.addEventListener('click', (event) => {
          event.stopPropagation()
          const current = selectedPointsRef.current ?? selectedPoints
          const a = current[index]
          const b = current[index + 1]
          emit([...current.slice(0, index + 1), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ...current.slice(index + 1)])
        })
        markers.push(middle)
      }
    })
    trackHandlesLive.current = markers
  }, [map, viewMode, trackDrawActive, selectedTrackId, selectedPoints, onTrackPoints])

  // The crossovers a train through the selected junction runs through: a dashed line and numbered handles.
  const viaPoints = viaDrawActive ? viaDraft : (liveMarkers.find((marker) => marker.id === selectedMarkerId)?.via ?? null)
  useEffect(() => {
    const instance = mapRef.current
    const points = viaPoints ?? []
    viaDataRef.current = {
      type: 'FeatureCollection',
      features: points.length >= 2
        ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.map(([lat, lng]) => [lng, lat]) } }]
        : [],
    }
    ;(instance?.getSource('via') as GeoJSONSource | undefined)?.setData(viaDataRef.current)
    const handles = viaHandlesRef.current
    if (!instance || viewMode !== 'markers' || !points.length) {
      handles.forEach((handle) => handle.remove())
      viaHandlesRef.current = []
      return
    }
    if (handles.length === points.length) {
      handles.forEach((handle, index) => handle.setLngLat([points[index][1], points[index][0]]))
      return
    }
    handles.forEach((handle) => handle.remove())
    viaHandlesRef.current = points.map(([lat, lng], index) => {
      const element = document.createElement('div')
      element.className = 'via-handle'
      element.textContent = String(index + 1)
      const handle = new maplibregl.Marker({ element, draggable: !viaDrawActive }).setLngLat([lng, lat]).addTo(instance)
      const report = () => {
        const at = handle.getLngLat()
        handlers.current.onViaPointMove?.(index, { lat: at.lat, lng: at.lng })
      }
      handle.on('drag', report)
      handle.on('dragend', report)
      return handle
    })
  }, [map, viewMode, viaDrawActive, viaPoints])

  useEffect(() => {
    const features: GeoJSON.Feature[] = []
    for (const marker of liveMarkers) {
      if (!marker.gate) continue
      features.push({
        type: 'Feature',
        properties: { selected: marker.id === selectedMarkerId },
        geometry: { type: 'LineString', coordinates: marker.gate.map(([lat, lng]) => [lng, lat]) },
      })
    }
    if (gateDraft.length >= 2) {
      features.push({
        type: 'Feature',
        properties: { selected: true },
        geometry: { type: 'LineString', coordinates: gateDraft.map(([lat, lng]) => [lng, lat]) },
      })
    }
    for (const [lat, lng] of gateDraft) {
      features.push({ type: 'Feature', properties: { selected: true }, geometry: { type: 'Point', coordinates: [lng, lat] } })
    }
    gateDataRef.current = { type: 'FeatureCollection', features }
    ;(mapRef.current?.getSource('gates') as GeoJSONSource | undefined)?.setData(gateDataRef.current)
  }, [liveMarkers, selectedMarkerId, gateDraft, map])

  useEffect(() => {
    liveDataRef.current = liveCollection
    const source = mapRef.current?.getSource('live-markers') as GeoJSONSource | undefined
    source?.setData(liveCollection)
  }, [liveCollection, map])

  useEffect(() => {
    viewModeRef.current = viewMode
    const instance = mapRef.current
    if (!instance) return
    // Shift places a track point without snapping, so it must not also start a zoom box.
    if (viewMode === 'track') instance.boxZoom.disable()
    else instance.boxZoom.enable()
    const showStations = viewMode === 'stations'
    const apply = () => {
      for (const id of ['stations-hit', 'stations-dots']) {
        if (instance.getLayer(id)) instance.setLayoutProperty(id, 'visibility', showStations ? 'visible' : 'none')
      }
      for (const id of ['live-hit', 'live-dots']) {
        if (instance.getLayer(id)) instance.setLayoutProperty(id, 'visibility', viewMode === 'markers' ? 'visible' : 'none')
      }
      for (const id of ['track-hit', 'track-line']) {
        if (instance.getLayer(id)) instance.setLayoutProperty(id, 'visibility', viewMode === 'track' ? 'visible' : 'none')
      }
      // Edited and drawn track shows in every view but the editor, which draws it itself.
      setOurRailVisible(instance, viewMode !== 'track')
      setTrackOverridesVisible(instance, false)
      if (viewMode !== 'track') {
        invalidateTrackOverrides()
        void refreshTrackOverrides(instance)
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

  // Every point on the selected marker's line is a handle, so the line can be moved without redrawing it.
  const gatePoints = selectedLive?.gate ?? null
  useEffect(() => {
    const instance = mapRef.current
    const handles = gateHandlesRef.current
    if (!instance || viewMode !== 'markers' || gateDrawActive || !gatePoints) {
      handles.forEach((handle) => handle.remove())
      gateHandlesRef.current = []
      return
    }
    if (handles.length === gatePoints.length) {
      handles.forEach((handle, index) => handle.setLngLat([gatePoints[index][1], gatePoints[index][0]]))
      return
    }
    handles.forEach((handle) => handle.remove())
    gateHandlesRef.current = gatePoints.map(([lat, lng], index) => {
      const element = document.createElement('div')
      element.className = 'gate-handle'
      element.title = 'Drag to move this point of the line'
      const handle = new maplibregl.Marker({ element, draggable: true }).setLngLat([lng, lat]).addTo(instance)
      const report = () => {
        const at = handle.getLngLat()
        handlers.current.onGatePointMove?.(index, { lat: at.lat, lng: at.lng })
      }
      handle.on('drag', report)
      handle.on('dragend', report)
      return handle
    })
  }, [map, viewMode, gateDrawActive, gatePoints])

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
          {[...TRACKS_BASEMAP_GROUPS, ...(allowGoogleBasemap ? [TRACKS_ADMIN_BASEMAP_GROUP] : [])].map((group) => (
            <section key={group.title} className="svc-journey-map__layer-group" aria-label={group.title}>
              <h3 className="svc-journey-map__layer-title">{group.title}</h3>
              <div className="svc-journey-map__layer-grid" role="radiogroup" aria-label={group.title}>
                {group.styles.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={shownBasemap === item.id}
                    className={shownBasemap === item.id ? 'svc-journey-map__layer-option svc-journey-map__layer-option--on' : 'svc-journey-map__layer-option'}
                    onClick={() => {
                      if (item.id === 'google') {
                        // Not saved as the shared choice: the service pages must not start on it.
                        setGoogleNote('')
                        void (async () => {
                          const token = await adminIdToken()
                          googleTokenRef.current = token
                          const response = await fetch('/api/google-satellite/status', {
                            headers: token ? { Authorization: `Bearer ${token}` } : {},
                            cache: 'no-store',
                          }).catch(() => null)
                          const body = (await response?.json().catch(() => null)) as { configured?: boolean } | null
                          if (!response?.ok || !body?.configured) {
                            setGoogleNote(
                              response?.ok
                                ? 'Google satellite is not set up on this site yet. It needs GOOGLE_MAPS_TILES_KEY on the server.'
                                : 'Google satellite is for signed-in station editors.',
                            )
                            return
                          }
                          setBasemap('google')
                          setLayersOpen(false)
                        })()
                        return
                      }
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
                    <img className="svc-journey-map__layer-swatch" src={`/map-styles/${item.id === 'google' ? 'satellite' : item.id}.jpg`} alt="" />
                    {item.label}
                  </button>
                ))}
              </div>
            </section>
          ))}
          {googleNote ? <p className="lm-muted" role="status">{googleNote}</p> : null}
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
                  {[tracksBasemapCredit(shownBasemap), TRACKS_RAIL_CREDIT].filter(Boolean).join('\n')}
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
