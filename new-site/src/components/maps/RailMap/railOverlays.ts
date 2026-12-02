import type * as maplibregl from 'maplibre-gl'

import { RAIL_MAX_ZOOM, tracksRailInk } from '@/utils/tracksDarkStyle'
import type { HistoryView, RailMapLine, RailMapSettings } from './types'

const ORM_RASTER_TILES = ['a', 'b', 'c'].map((s) => `https://${s}.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png`)
const ORM_RASTER_ATTRIBUTION =
  'Style: <a href="https://creativecommons.org/licenses/by-sa/2.0/">CC-BY-SA 2.0</a> <a href="https://www.openrailwaymap.org/">OpenRailwayMap</a>'
/** OpenRailwayMap's vector tiles. Every line has a `state`, so lines in use can be drawn without the rest. */
const ORM_VECTOR_URL = 'https://openrailwaymap.app/railway_line_high,railway_text_km'
/** The same lines, simplified, for zooming out. The detailed tiles start at zoom 7. */
const ORM_LOW_URL = 'https://openrailwaymap.app/standard_railway_line_low'
const ORM_VECTOR_ATTRIBUTION = '<a href="https://www.openrailwaymap.org/" target="_blank" rel="noreferrer">OpenRailwayMap</a>'
/** OpenHistoricalMap's public vector tiles. Railway lines there carry the dates they were open. */
const OHM_TILES = ['https://vtiles.openhistoricalmap.org/maps/osm/{z}/{x}/{y}.pbf']
const OHM_ATTRIBUTION = '<a href="https://www.openhistoricalmap.org/" target="_blank" rel="noreferrer">OpenHistoricalMap</a>'

/** The year the present map stands for. Before it, the present lines are hidden and the historic ones are shown. */
export const PRESENT_YEAR = 2026
/** The earliest year of the time slider. */
export const EARLIEST_YEAR = 1825

const PRESENT_LAYERS = ['orm-present-low-line', 'orm-present-casing', 'orm-present-line', 'orm-present-service-casing', 'orm-present-service-line']

export type LineFeatures = GeoJSON.FeatureCollection<GeoJSON.LineString, { kind: 'casing' | 'line'; colour: string }>

/** The lines as map features: every casing, then every line, so no casing is drawn over a line. */
export function lineFeatures(lines: RailMapLine[]): LineFeatures {
  const features: LineFeatures['features'] = []
  const add = (kind: 'casing' | 'line', colour: string, line: RailMapLine) =>
    features.push({
      type: 'Feature',
      properties: { kind, colour },
      geometry: { type: 'LineString', coordinates: line.coordinates.map(([lat, lng]) => [lng, lat]) },
    })
  for (const line of lines) if (line.casing && line.coordinates.length >= 2) add('casing', line.casing, line)
  for (const line of lines) if (line.coordinates.length >= 2) add('line', line.colour, line)
  return { type: 'FeatureCollection', features }
}

/** Which historic lines to draw. Railway lines only, and in a year only those open in it. */
export function historyFilter(history: HistoryView): maplibregl.FilterSpecification {
  const railway: maplibregl.FilterSpecification = [
    'all',
    ['==', ['get', 'class'], 'railway'],
    ['in', ['get', 'type'], ['literal', ['rail', 'narrow_gauge', 'light_rail', 'preserved', 'disused', 'abandoned', 'razed']]],
  ]
  if (history.mode !== 'year') return railway
  return [
    'all',
    railway,
    ['<=', ['floor', ['coalesce', ['get', 'start_decdate'], 0]], history.year],
    ['<=', history.year, ['coalesce', ['get', 'end_decdate'], 9999]],
  ]
}

/** True when today's lines are on show: not when the map is set to a year before now. */
export function showsToday(history: HistoryView): boolean {
  return history.mode !== 'year' || history.year >= PRESENT_YEAR
}

export interface RailLayersOptions {
  /** The colour of the track: `tracksRailInk(basemap)`. Black on a light map, light grey on a dark map or satellite. */
  ink: string
  showRailwayMap: boolean
  operationalOnly: boolean
  history: HistoryView
  /** The layer to put the railway under, usually the first place name, so names stay readable. */
  beforeId?: string
}

/** The first label layer of a style, which the railway goes under. */
export function firstLabelLayer(map: maplibregl.Map): string | undefined {
  return map.getStyle().layers?.find((layer) => layer.type === 'symbol')?.id
}

/**
 * Puts the railway on a loaded style, or brings it up to date if it is there: the lines in use (or every line, or the
 * lines of one year) from OpenRailwayMap and OpenHistoricalMap. A new style has none of it, so run this on every style
 * load as well as when a setting changes. Any map can use it, whatever else it draws.
 */
export function installRailLayers(map: maplibregl.Map, { ink, showRailwayMap, operationalOnly, history, beforeId }: RailLayersOptions) {
  const onDark = ink !== '#000000'
  const casing = onDark ? '#000000' : '#ffffff'

  if (!map.getSource('ohm')) {
    map.addSource('ohm', { type: 'vector', tiles: OHM_TILES, minzoom: 0, maxzoom: 16, attribution: OHM_ATTRIBUTION })
  }
  if (!map.getLayer('ohm-rail')) {
    map.addLayer({
      id: 'ohm-rail',
      type: 'line',
      source: 'ohm',
      'source-layer': 'transport_lines',
      minzoom: 7,
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: {
        'line-color': onDark ? '#fb923c' : '#9a3412',
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1, 14, 3],
        'line-opacity': 0.9,
        // Lines that are gone are dashed, the ones that were open are solid.
        'line-dasharray': ['case', ['in', ['get', 'type'], ['literal', ['disused', 'abandoned', 'razed']]], ['literal', [2, 2]], ['literal', [1, 0]]],
      },
    }, beforeId)
  }
  map.setFilter('ohm-rail', historyFilter(history))
  map.setLayoutProperty('ohm-rail', 'visibility', history.mode === 'present' ? 'none' : 'visible')

  if (!map.getSource('orm-vector')) {
    map.addSource('orm-vector', { type: 'vector', url: ORM_VECTOR_URL, attribution: ORM_VECTOR_ATTRIBUTION })
  }
  if (!map.getSource('orm-low')) {
    map.addSource('orm-low', { type: 'vector', url: ORM_LOW_URL, encoding: 'mlt', attribution: ORM_VECTOR_ATTRIBUTION })
  }
  // Lines in use: a casing, then the line. Service tracks (sidings, yards) only once zoomed in.
  const inUse: maplibregl.FilterSpecification = ['==', ['get', 'state'], 'present']
  if (!map.getLayer('orm-present-low-line')) {
    map.addLayer({
      id: 'orm-present-low-line',
      type: 'line',
      source: 'orm-low',
      'source-layer': 'standard_railway_line_low',
      minzoom: 0,
      maxzoom: 7,
      filter: inUse,
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': ink, 'line-width': ['interpolate', ['linear'], ['zoom'], 0, 0.4, 7, 1.1] },
    }, beforeId)
  }
  const kinds: Array<[string, maplibregl.FilterSpecification, number, number]> = [
    ['', ['all', inUse, ['!', ['has', 'service']]], 7, 1.6],
    ['-service', ['all', inUse, ['has', 'service']], 13, 1],
  ]
  for (const [suffix, filter, minzoom, width] of kinds) {
    for (const part of ['casing', 'line'] as const) {
      const id = `orm-present${suffix}-${part}`
      if (map.getLayer(id)) continue
      map.addLayer({
        id,
        type: 'line',
        source: 'orm-vector',
        'source-layer': 'railway_line_high',
        minzoom,
        filter,
        layout: { 'line-cap': 'butt', 'line-join': 'round' },
        paint:
          part === 'casing'
            ? { 'line-color': casing, 'line-opacity': 0.8, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, width * 1.8, 16, width * 5] }
            : { 'line-color': ink, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, width * 0.7, 16, width * 2.4] },
      }, beforeId)
    }
  }
  if (!map.getSource('orm')) {
    map.addSource('orm', { type: 'raster', tiles: ORM_RASTER_TILES, tileSize: 256, maxzoom: RAIL_MAX_ZOOM, attribution: ORM_RASTER_ATTRIBUTION })
  }
  if (!map.getLayer('orm')) map.addLayer({ id: 'orm', type: 'raster', source: 'orm' }, beforeId)

  const today = showsToday(history)
  map.setLayoutProperty('orm', 'visibility', showRailwayMap && today && !operationalOnly ? 'visible' : 'none')
  for (const id of PRESENT_LAYERS) map.setLayoutProperty(id, 'visibility', showRailwayMap && today && operationalOnly ? 'visible' : 'none')
}

/** Shows or hides the railway layers a map has, without touching the rest of its settings. */
export function setRailLayersVisible(map: maplibregl.Map, visible: boolean, operationalOnly = true) {
  const raster = visible && !operationalOnly
  const present = visible && operationalOnly
  if (map.getLayer('orm')) map.setLayoutProperty('orm', 'visibility', raster ? 'visible' : 'none')
  for (const id of PRESENT_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', present ? 'visible' : 'none')
}

/**
 * The railway for a map that draws it with the usual settings: lines in use, now, under the place names. The two
 * older maps use this; `RailMap` passes its viewer's settings to `installRailLayers` instead.
 */
export function attachRailLayers(map: maplibregl.Map, ink: string, visible = true) {
  installRailLayers(map, { ink, showRailwayMap: visible, operationalOnly: true, history: { mode: 'present' }, beforeId: firstLabelLayer(map) })
}

export interface RailOverlayState extends RailMapSettings {
  lines: LineFeatures
}

/** The railway and the page's lines, for `RailMap`. See `installRailLayers`. */
export function installRailOverlays(map: maplibregl.Map, { basemap, showRailwayMap, operationalOnly, history, lines }: RailOverlayState) {
  installRailLayers(map, { ink: tracksRailInk(basemap), showRailwayMap, operationalOnly, history, beforeId: firstLabelLayer(map) })

  // The page's own lines go last, so they are drawn over the railway.
  if (!map.getSource('lines')) map.addSource('lines', { type: 'geojson', data: lines })
  else (map.getSource('lines') as maplibregl.GeoJSONSource).setData(lines)
  const lineLayout = { 'line-cap': 'round', 'line-join': 'round' } as const
  if (!map.getLayer('lines-casing')) {
    map.addLayer({
      id: 'lines-casing',
      type: 'line',
      source: 'lines',
      filter: ['==', ['get', 'kind'], 'casing'],
      layout: lineLayout,
      paint: { 'line-color': ['get', 'colour'], 'line-width': 11, 'line-opacity': 0.85 },
    })
  }
  if (!map.getLayer('lines-line')) {
    map.addLayer({
      id: 'lines-line',
      type: 'line',
      source: 'lines',
      filter: ['==', ['get', 'kind'], 'line'],
      layout: lineLayout,
      paint: { 'line-color': ['get', 'colour'], 'line-width': 6, 'line-opacity': 0.95 },
    })
  }
}
