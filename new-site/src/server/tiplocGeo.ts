import geo from '../data/tiploc-geo.json'
import { isValidStationCoordinate } from '@/utils/stationCoordinates'

/** TIPLOC → [lat, lng], built from rail-core/tt/ref/tiplocs-merged*.csv. */
const TIPLOC_GEO = geo as Record<string, number[]>

const TIPLOC_KEY = /^[A-Z0-9]{2,12}$/

/**
 * TIPLOC → [lat, lng] from the bundled list, with hand-placed points from the
 * query server laid over it (see rail-core marker-overrides). Pass `overrides` from
 * fetchMarkerOverrides.
 */
export function lookupTiplocCoords(
  tiplocs: readonly string[],
  overrides: Record<string, [number, number]> = {},
): Record<string, [number, number]> {
  const coords: Record<string, [number, number]> = {}
  const seen = new Set<string>()
  for (const raw of tiplocs) {
    const tip = String(raw || '').trim().toUpperCase()
    if (!TIPLOC_KEY.test(tip) || seen.has(tip)) continue
    seen.add(tip)
    if (seen.size > 800) break
    const hit = overrides[tip] ?? TIPLOC_GEO[tip]
    const lat = hit?.[0]
    const lng = hit?.[1]
    if (lat === undefined || lng === undefined || !isValidStationCoordinate(lat, lng)) continue
    coords[tip] = [lat, lng]
  }
  return coords
}

const OVERRIDES_TTL_MS = 60_000
const overridesCache = new Map<string, { at: number; points: Record<string, [number, number]> }>()

/** Hand-placed TIPLOC points from the query server. Empty when it cannot be reached. */
export async function fetchMarkerOverrides(origin: string, apiKey: string): Promise<Record<string, [number, number]>> {
  const hit = overridesCache.get(origin)
  if (hit && Date.now() - hit.at < OVERRIDES_TTL_MS) return hit.points
  let points: Record<string, [number, number]> = {}
  try {
    const response = await fetch(`${origin}/api/marker-overrides`, {
      headers: apiKey ? { 'X-API-Key': apiKey } : {},
      signal: AbortSignal.timeout(2000),
      cache: 'no-store',
    })
    if (response.ok) {
      const body = (await response.json()) as { points?: Record<string, [number, number]> }
      points = body.points ?? {}
    }
  } catch {
    /* The bundled list still answers. */
  }
  overridesCache.set(origin, { at: Date.now(), points })
  return points
}
