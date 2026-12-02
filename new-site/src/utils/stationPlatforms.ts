/**
 * The platforms of one station, read from the query server's `/api/darwin/platforms`
 * answer (`at=st~lat~lng~*` returns every platform, keyed `st~ref`). The coordinates
 * come from the server, which holds quai's platform index and the measured fixes, so
 * nothing here decides where a platform is.
 */

export type StationPlatform = {
  /** The platform number as the server keys it, for example "3" or "11B". */
  ref: string
  /** Where a train stands on it: the stop position when there is one, else the platform. */
  lat: number
  lng: number
}

/** The request value that asks for every platform at a station pin. */
export function platformsAtQuery(lat: number, lng: number): string {
  return `st~${lat}~${lng}~*`
}

/** 1, 2, 10, 10A, 11B: platform numbers in natural order, not text order. */
export function comparePlatformRefs(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

function finitePair(value: unknown): { lat: number; lng: number } | null {
  if (Array.isArray(value)) {
    const [lat, lng] = value
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat: Number(lat), lng: Number(lng) } : null
  }
  if (value && typeof value === 'object') {
    const { lat, lng } = value as { lat?: unknown; lng?: unknown }
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat: Number(lat), lng: Number(lng) } : null
  }
  return null
}

/** The platforms in a server answer, in natural order. Entries without a usable point are left out. */
export function parseStationPlatforms(body: unknown): StationPlatform[] {
  const coords = (body as { coords?: Record<string, unknown> } | null)?.coords
  if (!coords || typeof coords !== 'object') return []
  const found: StationPlatform[] = []
  for (const [key, value] of Object.entries(coords)) {
    if (!key.startsWith('st~')) continue
    const ref = key.slice(3).trim()
    if (!ref) continue
    const raw = value as { stand?: unknown; lat?: unknown; lng?: unknown } | null
    const point = finitePair(raw?.stand) ?? finitePair({ lat: raw?.lat, lng: raw?.lng })
    if (point) found.push({ ref, ...point })
  }
  return found.sort((a, b) => comparePlatformRefs(a.ref, b.ref))
}
