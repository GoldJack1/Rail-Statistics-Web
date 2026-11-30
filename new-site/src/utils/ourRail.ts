import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import { fetchDarwin } from './darwinReadyFetch'
import { filletSharpBend } from './filletBend'

/**
 * Our own rail geometry, drawn on every map in place of OpenRailwayMap. The query server sends the
 * imported lines with the hand edits already in, as one file named by its revision, so the browser
 * and the CDN keep it until an edit changes it.
 */
const SOURCE = 'our-rail'
const LAYER = 'our-rail-line'
const TRAM_SOURCE = 'our-supertram'
const TRAM_LAYER = 'our-supertram-line'
const TRAM_FILE = '/data/gb-supertram-lines.json'
const TRAM_COLOUR = '#ff5700'
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

type Network = { revision: number; lines: Array<[string, number[]]> }

let loaded: { revision: number; data: GeoJSON.FeatureCollection } | null = null
let pending: Promise<GeoJSON.FeatureCollection> | null = null
let tram: GeoJSON.FeatureCollection | null = null

/** The Sheffield Supertram, from OpenStreetMap like the rest. A small static file, fetched once. */
async function loadTram(): Promise<GeoJSON.FeatureCollection> {
  if (tram) return tram
  try {
    const response = await fetch(TRAM_FILE)
    const body = (await response.json()) as { lines?: Array<Array<[number, number]>> }
    tram = {
      type: 'FeatureCollection',
      features: (body.lines ?? []).map((line) => {
        const flat = line.flat()
        return { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: smoothTrack(flat) } }
      }),
    }
  } catch {
    tram = EMPTY
  }
  return tram
}

/** Units of a tenth of a metre, so the curve keeps its fine shape. */
const DM_PER_DEG = 1_113_200
/** The longest a corner is cut back on each side, 30 m, and the smallest bend that is rounded, one degree. */
const CORNER_CUT_DM = 300
const MIN_BEND = (1 * Math.PI) / 180

const pointKey = (lng: number, lat: number) => `${lng},${lat}`

/** Points that more than one line passes through. A junction or a crossover meets there, so it must not move. */
export function sharedPoints(lines: Array<[string, number[]]>): Set<string> {
  const seen = new Map<string, number>()
  for (const [, flat] of lines) {
    const own = new Set<string>()
    for (let i = 0; i + 1 < flat.length; i += 2) own.add(pointKey(flat[i], flat[i + 1]))
    for (const key of own) seen.set(key, (seen.get(key) ?? 0) + 1)
  }
  const shared = new Set<string>()
  for (const [key, count] of seen) if (count > 1) shared.add(key)
  return shared
}

/**
 * Rounds the corners in a line the way a real track curves. Both ends stay where they are, and so does
 * every point another line also passes through, so junctions and crossovers still meet.
 */
export function smoothTrack(flat: number[], shared: Set<string> = new Set()): Array<[number, number]> {
  const cos = Math.cos((flat[1] * Math.PI) / 180)
  const count = flat.length / 2
  const out: Array<[number, number]> = []
  let start = 0
  const flush = (end: number) => {
    const local: Array<[number, number]> = []
    for (let k = start; k <= end; k++) local.push([flat[k * 2] * cos * DM_PER_DEG, flat[k * 2 + 1] * DM_PER_DEG])
    const curved = local.length > 2 ? filletSharpBend(local, CORNER_CUT_DM, MIN_BEND) : local
    curved.forEach(([x, y], index) => {
      if (out.length && index === 0) return
      if (index === 0) out.push([flat[start * 2], flat[start * 2 + 1]])
      else if (index === curved.length - 1) out.push([flat[end * 2], flat[end * 2 + 1]])
      else out.push([Math.round((x / cos / DM_PER_DEG) * 1e6) / 1e6, Math.round((y / DM_PER_DEG) * 1e6) / 1e6])
    })
    start = end
  }
  for (let i = 1; i < count; i++) {
    if (i === count - 1 || shared.has(pointKey(flat[i * 2], flat[i * 2 + 1]))) flush(i)
  }
  return out
}

function toCollection(network: Network): GeoJSON.FeatureCollection {
  const shared = sharedPoints(network.lines)
  return {
    type: 'FeatureCollection',
    features: network.lines.map(([id, flat]) => {
      const coordinates = smoothTrack(flat, shared)
      return { type: 'Feature' as const, properties: { id }, geometry: { type: 'LineString' as const, coordinates } }
    }),
  }
}

/** The network for a revision. A newer revision replaces the kept copy. */
export async function loadOurRail(revision: number): Promise<GeoJSON.FeatureCollection> {
  if (loaded && loaded.revision === revision) return loaded.data
  if (!pending) {
    pending = fetchDarwin(`/api/darwin/track-network?rev=${revision}`)
      .then(async (response) => (response.ok ? ((await response.json()) as Network) : null))
      .catch(() => null)
      .then((network) => {
        const data = network ? toCollection(network) : (loaded?.data ?? EMPTY)
        if (network) loaded = { revision, data }
        return data
      })
      .finally(() => {
        pending = null
      })
  }
  return pending
}

/** Adds the rail layer, under the place names, and fills it when the network arrives. Safe to call again after a style change. */
export function attachOurRail(map: MapLibreMap, ink: string, revision: number, visible = true): void {
  if (!map.getSource(SOURCE)) {
    map.addSource(SOURCE, { type: 'geojson', data: loaded?.data ?? EMPTY, tolerance: 0.1, buffer: 32 })
    const firstLabel = map.getStyle().layers?.find((layer) => layer.type === 'symbol')?.id
    map.addLayer(
      {
        id: LAYER,
        type: 'line',
        source: SOURCE,
        layout: { visibility: visible ? 'visible' : 'none', 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ink,
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.7, 8, 1.2, 12, 2, 16, 3.2, 19, 5],
          'line-opacity': 1,
        },
      },
      firstLabel,
    )
    map.addSource(TRAM_SOURCE, { type: 'geojson', data: tram ?? EMPTY, tolerance: 0.1, buffer: 32 })
    map.addLayer(
      {
        id: TRAM_LAYER,
        type: 'line',
        source: TRAM_SOURCE,
        minzoom: 7,
        layout: { visibility: visible ? 'visible' : 'none', 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': TRAM_COLOUR,
          'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.8, 12, 2, 16, 3.2, 19, 5],
        },
      },
      firstLabel,
    )
    void loadTram().then((data) => (map.getSource(TRAM_SOURCE) as GeoJSONSource | undefined)?.setData(data))
  } else {
    map.setPaintProperty(LAYER, 'line-color', ink)
  }
  // The revision comes from the overrides answer. Without it the caller fetches once that has arrived.
  if (revision || loaded) void refreshOurRail(map, revision || loaded?.revision || 0)
}

export async function refreshOurRail(map: MapLibreMap, revision: number): Promise<void> {
  const data = await loadOurRail(revision)
  ;(map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(data)
}

export function setOurRailVisible(map: MapLibreMap, visible: boolean): void {
  for (const id of [LAYER, TRAM_LAYER]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
  }
}
