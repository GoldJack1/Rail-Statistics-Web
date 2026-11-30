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
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

type Network = { revision: number; lines: Array<[string, number[]]> }

let loaded: { revision: number; data: GeoJSON.FeatureCollection } | null = null
let pending: Promise<GeoJSON.FeatureCollection> | null = null

/** Units of a tenth of a metre, so the curve keeps its fine shape. */
const DM_PER_DEG = 1_113_200
/** The longest a corner is cut back on each side, 30 m, and the smallest bend that is rounded, one degree. */
const CORNER_CUT_DM = 300
const MIN_BEND = (1 * Math.PI) / 180

/** Rounds the corners in a line the way a real track curves. Both ends stay where they are, so joins still meet. */
export function smoothTrack(flat: number[]): Array<[number, number]> {
  const cos = Math.cos((flat[1] * Math.PI) / 180)
  const local: Array<[number, number]> = []
  for (let i = 0; i + 1 < flat.length; i += 2) local.push([flat[i] * cos * DM_PER_DEG, flat[i + 1] * DM_PER_DEG])
  const curved = local.length > 2 ? filletSharpBend(local, CORNER_CUT_DM, MIN_BEND) : local
  return curved.map(([x, y], index) => {
    if (index === 0) return [flat[0], flat[1]]
    if (index === curved.length - 1) return [flat[flat.length - 2], flat[flat.length - 1]]
    return [Math.round((x / cos / DM_PER_DEG) * 1e6) / 1e6, Math.round((y / DM_PER_DEG) * 1e6) / 1e6]
  })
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
    map.addSource(SOURCE, { type: 'geojson', data: loaded?.data ?? EMPTY, tolerance: 0.6, buffer: 32 })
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
  if (map.getLayer(LAYER)) map.setLayoutProperty(LAYER, 'visibility', visible ? 'visible' : 'none')
}
