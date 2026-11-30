import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import { fetchDarwin } from './darwinReadyFetch'
import { curveLine, type XY } from './curveLine'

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

const M_PER_DEG = 111_320

/**
 * A smooth line through every point of a track, the way a real track curves. The curve passes through
 * each mapped point, so both ends and every junction and crossover point stay exactly where they are.
 */
export function smoothTrack(flat: number[]): Array<[number, number]> {
  const cos = Math.cos((flat[1] * Math.PI) / 180)
  const local: XY[] = []
  for (let i = 0; i + 1 < flat.length; i += 2) local.push([flat[i] * cos * M_PER_DEG, flat[i + 1] * M_PER_DEG])
  return curveLine(local).map(([x, y]) => [Math.round((x / cos / M_PER_DEG) * 1e6) / 1e6, Math.round((y / M_PER_DEG) * 1e6) / 1e6])
}

function toCollection(network: Network): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: network.lines.map(([id, flat]) => {
      const coordinates = smoothTrack(flat)
      return { type: 'Feature' as const, properties: { id }, geometry: { type: 'LineString' as const, coordinates } }
    }),
  }
}

const REVISION_CACHE_MS = 60_000
let revision: { at: number; value: number } | null = null
let revisionPending: Promise<number> | null = null

/** The revision of the rail the server holds. It changes when a hand edit is saved, and names the network file. */
export function railRevision(): number {
  return revision?.value ?? 0
}

/** Forget the kept revision, so the next read asks the server. Called after a save. */
export function invalidateRail(): void {
  revision = null
}

async function loadRevision(): Promise<number> {
  if (revision && Date.now() - revision.at < REVISION_CACHE_MS) return revision.value
  if (!revisionPending) {
    revisionPending = fetchDarwin('/api/darwin/track-overrides')
      .then(async (response) => (response.ok ? ((await response.json()) as { revision?: number }) : null))
      .catch(() => null)
      .then((body) => {
        const value = Number(body?.revision ?? revision?.value ?? 0)
        revision = { at: Date.now(), value }
        return value
      })
      .finally(() => {
        revisionPending = null
      })
  }
  return revisionPending
}

/** The network for a revision. A newer revision replaces the kept copy. */
async function loadOurRail(revision: number): Promise<GeoJSON.FeatureCollection> {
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
function attachOurRail(map: MapLibreMap, ink: string, visible: boolean): void {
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
}

/** Draws the network on a map, asking the server which revision to fetch. */
export async function refreshRail(map: MapLibreMap): Promise<void> {
  const data = await loadOurRail(await loadRevision())
  ;(map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(data)
}

/**
 * The rail on a map: our own geometry, with the hand edits in, so the maps and the router use the same
 * track. Safe to call again after a style change.
 */
export function attachRailLayers(map: MapLibreMap, ink: string, visible = true): void {
  attachOurRail(map, ink, visible)
  void refreshRail(map)
}

export function setRailVisible(map: MapLibreMap, visible: boolean): void {
  for (const id of [LAYER, TRAM_LAYER]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
  }
}
