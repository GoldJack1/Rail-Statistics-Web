/**
 * The stops of a Test-Map route: a start, any number of vias, and an end. Everything here is pure, so
 * the page can keep one list and change it by name, by map click, by platform and by drag.
 *
 * The first stop is the start (From), the last is the end (To), and any between are vias. A route needs
 * a start and an end, so a via can only be added once both are set.
 */
import { MAX_POINTS, type WaypointMode } from '@/utils/railRoute'
import type { StationHit } from '@/utils/stationLookup'
import type { StationPlatform } from '@/utils/stationPlatforms'

export interface Stop {
  id: number
  /** Where the router is asked to go: the station pin, or the platform chosen at it. */
  lat: number
  lng: number
  mode: WaypointMode
  /** The station, when the stop was picked by name. A stop placed by hand has none. */
  label?: string
  /** The station's own pin, which platforms are looked up at and which "any platform" returns to. */
  pin?: { lat: number; lng: number }
  /** The platform chosen at that station. */
  platform?: string
  /** A junction rather than a station. It has no platforms, and is a point on the track. */
  junction?: boolean
}

export type StopRole = 'from' | 'via' | 'to'

/** What to call a stop: its station and platform, or its coordinates when it was placed by hand. */
export function stopName(stop: Stop): string {
  if (!stop.label) return `${stop.lat.toFixed(5)}, ${stop.lng.toFixed(5)}`
  return stop.platform ? `${stop.label} · Platform ${stop.platform}` : stop.label
}

/**
 * A stop at a station, soft: the router may put it on any platform track. A junction is soft too, so the route may
 * pass it on any of the tracks there, and has no pin because it has no platforms.
 */
export function stationStop(id: number, hit: Pick<StationHit, 'name' | 'lat' | 'lng' | 'kind'>): Stop {
  if (hit.kind === 'junction') return { id, lat: hit.lat, lng: hit.lng, mode: 'soft', label: hit.name, junction: true }
  return { id, lat: hit.lat, lng: hit.lng, mode: 'soft', label: hit.name, pin: { lat: hit.lat, lng: hit.lng } }
}

/** A stop placed by hand, on the map. */
export function mapStop(id: number, lat: number, lng: number): Stop {
  return { id, lat, lng, mode: 'soft' }
}

/** A stop placed on one platform of its station. It is exact, as a platform stand is on the rail. */
export function stopOnPlatform(stop: Stop, platform: StationPlatform): Stop {
  return { ...stop, lat: platform.lat, lng: platform.lng, mode: 'hard', platform: platform.ref }
}

/** A stop back at its station pin, free to be placed on whichever platform the router likes. */
export function stopAtStation(stop: Stop): Stop {
  const next: Stop = { ...stop, platform: undefined }
  return stop.pin ? { ...next, lat: stop.pin.lat, lng: stop.pin.lng, mode: 'soft' } : next
}

/** A stop moved by hand. It is exact, and no longer the station or platform it was. */
export function stopMoved(stop: Stop, lat: number, lng: number): Stop {
  return { ...stop, lat, lng, mode: 'hard', label: undefined, pin: undefined, platform: undefined, junction: undefined }
}

export function stopWithMode(stop: Stop, mode: WaypointMode): Stop {
  return { ...stop, mode }
}

/**
 * Whether a train may reverse at a stop. A station or platform is a place a train stops, and it may turn back there,
 * as at a terminus or a bay. A junction or a point on the map is passed straight through when it is exact.
 */
export function stopMayReverse(stop: Stop): boolean {
  return stop.pin !== undefined
}

/** What each of `count` stops is: the first the start, the last the end, the rest vias. */
export function stopRole(index: number, count: number): StopRole {
  if (index === 0) return 'from'
  return index === count - 1 && count >= 2 ? 'to' : 'via'
}

/**
 * Puts a stop at a place in the list: on the stop that is there, or at the end when the list is
 * not that long yet. The list is never longer than the router takes.
 */
export function placeStop(stops: Stop[], index: number, stop: Stop): Stop[] {
  if (index < stops.length) return stops.map((existing, i) => (i === index ? stop : existing))
  return stops.length >= MAX_POINTS ? stops : [...stops, stop]
}

/** A stop added to the end of the route. The old end becomes a via. */
export function appendStop(stops: Stop[], stop: Stop): Stop[] {
  return stops.length >= MAX_POINTS ? stops : [...stops, stop]
}

/** A via, put just before the end. Nothing changes until there is a start and an end. */
export function insertViaStop(stops: Stop[], stop: Stop): Stop[] {
  if (stops.length < 2 || stops.length >= MAX_POINTS) return stops
  return [...stops.slice(0, -1), stop, stops[stops.length - 1]]
}

export function removeStop(stops: Stop[], id: number): Stop[] {
  return stops.filter((stop) => stop.id !== id)
}

/**
 * Moves a via one place towards the start (-1) or the end (1). The start and the end stay where they
 * are, so only vias move, and only among the vias.
 */
export function moveVia(stops: Stop[], id: number, delta: -1 | 1): Stop[] {
  const from = stops.findIndex((stop) => stop.id === id)
  const to = from + delta
  const isVia = (index: number) => index > 0 && index < stops.length - 1
  if (from === -1 || !isVia(from) || !isVia(to)) return stops
  const next = [...stops]
  ;[next[from], next[to]] = [next[to], next[from]]
  return next
}

export function updateStop(stops: Stop[], id: number, change: (stop: Stop) => Stop): Stop[] {
  return stops.map((stop) => (stop.id === id ? change(stop) : stop))
}
