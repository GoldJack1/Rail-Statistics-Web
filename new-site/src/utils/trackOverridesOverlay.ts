import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import { fetchDarwin } from './darwinReadyFetch'

type OverridePayload = {
  added?: Array<{ id: string; name?: string; points: Array<[number, number]> }>
  edited?: Array<{ id: string; points: Array<[number, number]> }>
}

const SOURCE = 'track-overrides'
const LAYER = 'track-overrides-line'
const CACHE_MS = 60_000
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

let cached: { at: number; data: GeoJSON.FeatureCollection } | null = null
let pending: Promise<GeoJSON.FeatureCollection> | null = null

export function trackOverridesCollection(payload: OverridePayload | null): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  for (const [kind, lines] of [['edited', payload?.edited ?? []], ['added', payload?.added ?? []]] as const) {
    for (const line of lines) {
      if (!Array.isArray(line.points) || line.points.length < 2) continue
      features.push({
        type: 'Feature',
        properties: { id: line.id, kind },
        geometry: { type: 'LineString', coordinates: line.points.map(([lat, lng]) => [lng, lat]) },
      })
    }
  }
  return { type: 'FeatureCollection', features }
}

/** Forget the kept copy, so the next read asks the server. Called after a save. */
export function invalidateTrackOverrides(): void {
  cached = null
}

async function loadTrackOverrides(): Promise<GeoJSON.FeatureCollection> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.data
  if (!pending) {
    pending = fetchDarwin('/api/darwin/track-overrides')
      .then(async (response) => (response.ok ? ((await response.json()) as OverridePayload) : null))
      .catch(() => null)
      .then((payload) => {
        const data = payload ? trackOverridesCollection(payload) : (cached?.data ?? EMPTY)
        cached = { at: Date.now(), data }
        return data
      })
      .finally(() => {
        pending = null
      })
  }
  return pending
}

/**
 * Draws the hand-edited and hand-drawn rail lines on a map, so a change made in the
 * track editor shows on every map and not only the editor. The map tiles themselves cannot
 * be edited, so the old line stays under an edited one. Safe to call again after a style change.
 */
export function attachTrackOverrides(map: MapLibreMap, visible = true): void {
  if (!map.getSource(SOURCE)) {
    map.addSource(SOURCE, { type: 'geojson', data: EMPTY })
    map.addLayer({
      id: LAYER,
      type: 'line',
      source: SOURCE,
      layout: { visibility: visible ? 'visible' : 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['match', ['get', 'kind'], 'added', '#51cf66', '#ff922b'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.5, 14, 3, 19, 5],
        'line-opacity': 0.9,
      },
    })
  }
  void refreshTrackOverrides(map)
}

export async function refreshTrackOverrides(map: MapLibreMap): Promise<void> {
  const data = await loadTrackOverrides()
  const source = map.getSource(SOURCE) as GeoJSONSource | undefined
  source?.setData(data)
}

export function setTrackOverridesVisible(map: MapLibreMap, visible: boolean): void {
  if (map.getLayer(LAYER)) map.setLayoutProperty(LAYER, 'visibility', visible ? 'visible' : 'none')
}
