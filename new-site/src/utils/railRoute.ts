/**
 * Client for RSRailRouter, the Rail Statistics rail router (`POST /api/rs-rail-route`).
 *
 * The routing itself lives in rail-core (`src/rs-rail-router`). This file only says what to ask and reads
 * the answer, so the Test-Map page and any other map can use it. Map data is © OpenStreetMap contributors.
 */

export type LatLngTuple = [number, number]

export type RouteProfile = 'train' | 'tram' | 'metro' | 'all'
/** An exact point is followed straight through. A soft one may be placed on any track nearly as near. */
export type WaypointMode = 'soft' | 'hard'

export const ROUTE_PROFILES: readonly RouteProfile[] = ['train', 'tram', 'metro', 'all']
export const MIN_POINTS = 2
export const MAX_POINTS = 30

export const POWER_SYSTEM_KEYS = ['25kv', '15kv', '3kv', '1.5kv', '750v'] as const
export const GAUGES = ['1676', '1668', '1600', '1524', '1520', '1435'] as const

export interface RouteFilters {
  avoidHighspeed: boolean
  /** Top speed in km/h. 0 leaves the train uncapped. */
  maxSpeed: number
  electrifiedOnly: boolean
  /** Keys of POWER_SYSTEM_KEYS. */
  power: string[]
  /** One of GAUGES, 'narrow', or '' for any. */
  gauge: string
}

export const NO_FILTERS: RouteFilters = {
  avoidHighspeed: false,
  maxSpeed: 0,
  electrifiedOnly: false,
  power: [],
  gauge: '',
}

export interface RouteRequest {
  /** [lat, lng] stops in order, start and end included. */
  points: LatLngTuple[]
  modes: WaypointMode[]
  /**
   * Whether a train may reverse at each stop, as a train does at a platform it stops at. Left out, a soft stop may and
   * an exact one may not.
   */
  reverse?: boolean[]
  profile: RouteProfile
  filters: RouteFilters
}

/** The body of a route request. */
export function routeRequestBody(request: RouteRequest): Record<string, unknown> {
  return {
    points: request.points,
    modes: request.modes,
    ...(request.reverse ? { reverse: request.reverse } : {}),
    profile: request.profile,
    // Filters only apply to the train profile, so they are not sent for the others.
    ...(request.profile === 'train' ? { filters: request.filters } : {}),
  }
}

/** [from, to, value] over the line's point indexes, `to` shared with the next `from`. */
export type DetailRange = [number, number, string | number]

export interface RouteResult {
  coordinates: LatLngTuple[]
  /** Where the router put each requested stop. */
  snapped: LatLngTuple[]
  distanceM: number
  durationS: number
  /** By stretch: electrified, max_speed, road_environment, railway, distance, time. */
  details: Record<string, DetailRange[]>
  /** The router's own timing, ms. */
  tookMs: number | null
  attribution: string
}

function readPoints(value: unknown): LatLngTuple[] {
  if (!Array.isArray(value)) return []
  const out: LatLngTuple[] = []
  for (const pair of value) {
    if (!Array.isArray(pair) || pair.length < 2) return []
    const lat = Number(pair[0])
    const lng = Number(pair[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return []
    out.push([lat, lng])
  }
  return out
}

function readDetails(raw: unknown): Record<string, DetailRange[]> {
  const out: Record<string, DetailRange[]> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [key, ranges] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(ranges)) continue
    out[key] = ranges.filter(
      (r): r is DetailRange =>
        Array.isArray(r) &&
        r.length >= 3 &&
        Number.isInteger(r[0]) &&
        Number.isInteger(r[1]) &&
        (typeof r[2] === 'string' || typeof r[2] === 'number'),
    )
  }
  return out
}

/** The answer to a route request, or the reason there is no line. */
export function parseRouteResponse(body: unknown): RouteResult | { error: string } {
  const answer = (body ?? {}) as Record<string, unknown>
  if (typeof answer.error === 'string' && answer.error) return { error: answer.error }
  const coordinates = readPoints(answer.coordinates)
  if (coordinates.length < 2) return { error: 'The router answered without a line' }
  return {
    coordinates,
    snapped: readPoints(answer.snapped),
    distanceM: Number(answer.distanceM) || 0,
    durationS: Number(answer.durationS) || 0,
    details: readDetails(answer.details),
    tookMs: typeof answer.tookMs === 'number' ? answer.tookMs : null,
    attribution: typeof answer.attribution === 'string' ? answer.attribution : '© OpenStreetMap contributors',
  }
}

function haversineM(a: LatLngTuple, b: LatLngTuple): number {
  const rad = Math.PI / 180
  const dLat = (b[0] - a[0]) * rad
  const dLng = (b[1] - a[1]) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)))
}

export interface ElectrificationSummary {
  electrifiedM: number
  nonElectrifiedM: number
  unknownM: number
}

/** Metres of the line by electrification, from the `electrified` detail's point ranges. */
export function summariseElectrification(
  coordinates: LatLngTuple[],
  ranges: DetailRange[] | undefined,
): ElectrificationSummary {
  const summary: ElectrificationSummary = { electrifiedM: 0, nonElectrifiedM: 0, unknownM: 0 }
  if (!ranges?.length) return summary
  for (const [from, to, value] of ranges) {
    let length = 0
    for (let i = Math.max(0, from); i < Math.min(to, coordinates.length - 1); i++) {
      length += haversineM(coordinates[i], coordinates[i + 1])
    }
    if (value === 'no') summary.nonElectrifiedM += length
    else if (typeof value === 'string' && value !== 'unknown') summary.electrifiedM += length
    else summary.unknownM += length
  }
  return summary
}
