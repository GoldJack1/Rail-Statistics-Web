import { NextResponse } from 'next/server'

import { requireDarwinAdminCached } from '@/app/api/darwin/_lib/requireDarwinAdmin'
import { fetchGoogleTile } from '@/server/googleSatellite'

export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ z: string; x: string; y: string }> }

/** Google satellite tiles for station editors only. The key never leaves the server. */
export async function GET(request: Request, context: RouteContext) {
  const gate = await requireDarwinAdminCached(request)
  if (gate && !gate.ok) return NextResponse.json({ error: 'unauthorized', message: gate.error }, { status: 401 })
  const { z, x, y } = await context.params
  if (!/^\d+$/.test(z) || !/^\d+$/.test(x) || !/^\d+$/.test(y)) return new NextResponse('Bad tile', { status: 400 })
  const zi = Number(z)
  const xi = Number(x)
  const yi = Number(y)
  const limit = 2 ** zi
  if (zi > 22 || xi >= limit || yi >= limit) return new NextResponse('Bad tile', { status: 400 })
  const tile = await fetchGoogleTile(zi, xi, yi)
  if (!tile.ok) return NextResponse.json({ error: tile.reason }, { status: tile.status })
  return new NextResponse(tile.body, {
    status: 200,
    headers: {
      'Content-Type': tile.contentType,
      // Google's terms do not allow keeping tiles. The browser may reuse one for a few minutes.
      'Cache-Control': 'private, max-age=300',
    },
  })
}
