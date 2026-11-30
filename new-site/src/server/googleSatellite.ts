/**
 * Google satellite tiles through the Map Tiles API, for the admin map style only.
 *
 * The key stays on the server (GOOGLE_MAPS_TILES_KEY) and is never sent to the browser. It needs
 * the Map Tiles API enabled in its Google Cloud project, and should be restricted to that API.
 * A session token is made once and reused: Google issues them for about two weeks.
 */
const SESSION_URL = 'https://tile.googleapis.com/v1/createSession'
const TILE_URL = 'https://tile.googleapis.com/v1/2dtiles'
const SESSION_MS = 6 * 24 * 60 * 60 * 1000

let session: { token: string; until: number } | null = null
let creating: Promise<string | null> | null = null

export function googleTilesKey(): string {
  return (process.env.GOOGLE_MAPS_TILES_KEY || '').trim()
}

export function googleTilesConfigured(): boolean {
  return googleTilesKey().length > 0
}

async function createSession(key: string): Promise<string | null> {
  const response = await fetch(`${SESSION_URL}?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mapType: 'satellite', language: 'en-GB', region: 'GB' }),
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) return null
  const body = (await response.json().catch(() => null)) as { session?: string } | null
  return body?.session ?? null
}

async function sessionToken(key: string, fresh = false): Promise<string | null> {
  if (!fresh && session && session.until > Date.now()) return session.token
  if (!creating) {
    creating = createSession(key)
      .then((token) => {
        session = token ? { token, until: Date.now() + SESSION_MS } : null
        return token
      })
      .catch(() => null)
      .finally(() => {
        creating = null
      })
  }
  return creating
}

export type TileResult =
  | { ok: true; body: ArrayBuffer; contentType: string }
  | { ok: false; status: number; reason: 'not_configured' | 'session' | 'upstream' }

/** One 256 px satellite tile. A rejected session is replaced once. */
export async function fetchGoogleTile(z: number, x: number, y: number): Promise<TileResult> {
  const key = googleTilesKey()
  if (!key) return { ok: false, status: 503, reason: 'not_configured' }
  for (const fresh of [false, true]) {
    const token = await sessionToken(key, fresh)
    if (!token) return { ok: false, status: 502, reason: 'session' }
    const response = await fetch(
      `${TILE_URL}/${z}/${x}/${y}?session=${encodeURIComponent(token)}&key=${encodeURIComponent(key)}`,
      { cache: 'no-store', signal: AbortSignal.timeout(8000) },
    ).catch(() => null)
    if (!response) return { ok: false, status: 504, reason: 'upstream' }
    if (response.ok) {
      return { ok: true, body: await response.arrayBuffer(), contentType: response.headers.get('content-type') || 'image/jpeg' }
    }
    // An expired or refused session: make a new one and ask again.
    if (!fresh && (response.status === 400 || response.status === 401 || response.status === 403)) continue
    return { ok: false, status: response.status, reason: 'upstream' }
  }
  return { ok: false, status: 502, reason: 'session' }
}
