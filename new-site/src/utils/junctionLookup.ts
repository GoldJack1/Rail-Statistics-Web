/**
 * Junctions as places to route via. They come from rail-core's location catalog, which names every place a train is
 * timed at, with coordinates from the TIPLOC geography. A junction has no platforms, so it is a point on the track.
 */
import type { LatLngTuple } from '@/utils/railRoute'
import { isValidStationCoordinate } from '@/utils/stationCoordinates'
import type { StationHit } from '@/utils/stationLookup'

export interface JunctionLocation {
  tiploc: string
  name: string
}

/** A name that says junction. Kept the same as rail-core's `isJunctionName`. */
const JUNCTION_WORD = /\b(?:junction|junctions|jn|jcn|jct)\b/i
/** A name that says it is something else on the same site: a siding, a depot, a signal. */
const NOT_A_JUNCTION = /\b(?:sidings?|sdgs?|depot|yard|signals?|sig)\b/i

export function isJunctionName(name: string | null | undefined): boolean {
  const text = String(name ?? '')
  return JUNCTION_WORD.test(text) && !NOT_A_JUNCTION.test(text)
}

/** The junctions in a location search answer. Anything else the server sent, for example an older server that does not filter, is left out. */
export function parseJunctionLocations(body: unknown): JunctionLocation[] {
  const rows = (body as { locations?: unknown } | null)?.locations
  if (!Array.isArray(rows)) return []
  const found: JunctionLocation[] = []
  for (const row of rows as Array<{ tiploc?: unknown; name?: unknown; crs?: unknown }>) {
    const tiploc = String(row?.tiploc ?? '').toUpperCase()
    const name = String(row?.name ?? '').trim()
    if (!tiploc || !name || String(row?.crs ?? '').trim()) continue
    if (isJunctionName(name)) found.push({ tiploc, name })
  }
  return found
}

/** The coordinates in a `/api/tiploc-coords` answer, by TIPLOC. */
export function parseTiplocCoords(body: unknown): Map<string, LatLngTuple> {
  const coords = (body as { coords?: Record<string, unknown> } | null)?.coords
  const out = new Map<string, LatLngTuple>()
  if (!coords || typeof coords !== 'object') return out
  for (const [tiploc, value] of Object.entries(coords)) {
    if (!Array.isArray(value)) continue
    const lat = Number(value[0])
    const lng = Number(value[1])
    if (isValidStationCoordinate(lat, lng)) out.set(tiploc.toUpperCase(), [lat, lng])
  }
  return out
}

/** Suggestions for the junctions that have a place on the map, in the order the server gave them. */
export function junctionHits(locations: JunctionLocation[], coords: Map<string, LatLngTuple>, limit = 6): StationHit[] {
  const hits: StationHit[] = []
  for (const { tiploc, name } of locations) {
    const at = coords.get(tiploc)
    if (!at) continue
    hits.push({ id: tiploc, name, crs: '', lat: at[0], lng: at[1], detail: `Junction · ${tiploc}`, kind: 'junction' })
    if (hits.length >= limit) break
  }
  return hits
}
