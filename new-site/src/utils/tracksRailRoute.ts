import type { LatLngTuple } from './brouterRailRoute'
import { resolveDarwinBrowserUrl } from './darwinReadyFetch'

export function splitRouteGaps(path: LatLngTuple[]): LatLngTuple[][] {
  const segments: LatLngTuple[][] = []
  let current: LatLngTuple[] = []
  const flush = () => {
    if (current.length >= 2) segments.push(current)
    current = []
  }
  for (const point of path) {
    if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
      flush()
      continue
    }
    current.push(point)
  }
  flush()
  return segments
}

/** The query service draws the line. */
export async function fetchJourneyRoute(
  points: LatLngTuple[],
  signal: AbortSignal,
): Promise<LatLngTuple[] | null> {
  if (points.length < 2) return null
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(), 12_000)
  const onAbort = () => timeout.abort()
  signal.addEventListener('abort', onAbort)
  let response: Response
  try {
    response = await fetch(resolveDarwinBrowserUrl('/api/darwin/journey-route'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ points }),
      signal: timeout.signal,
      cache: 'no-store',
    })
  } catch (error) {
    if (signal.aborted) throw error
    return null
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', onAbort)
  }
  if (!response.ok) return null
  const payload: unknown = await response.json()
  if (!payload || typeof payload !== 'object') return null
  const doc = payload as { ready?: unknown; segments?: unknown }
  if (doc.ready === false) return null
  const segments = doc.segments
  if (!Array.isArray(segments)) return null
  const joined: LatLngTuple[] = []
  for (const segment of segments) {
    if (!Array.isArray(segment) || segment.length < 2) continue
    if (joined.length) joined.push([Number.NaN, Number.NaN])
    for (const pair of segment) {
      if (!Array.isArray(pair) || pair.length < 2) continue
      const lat = Number(pair[0])
      const lng = Number(pair[1])
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue
      joined.push([lat, lng])
    }
  }
  return joined.length >= 2 ? joined : null
}

/**
 * The query service draws the line, on our own rail. A miss is an empty list: the browser has no router
 * of its own, so what the map shows is always what the rail router on the server found.
 */
export async function routeTracksJourney(
  points: LatLngTuple[],
  signal: AbortSignal,
  onProgress?: (path: LatLngTuple[]) => void,
): Promise<LatLngTuple[]> {
  if (points.length < 2) return points
  const remote = await fetchJourneyRoute(points, signal)
  if (remote && remote.length >= 2) {
    onProgress?.(remote)
    return remote
  }
  return []
}
