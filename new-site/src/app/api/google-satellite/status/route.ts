import { NextResponse } from 'next/server'

import { requireDarwinAdminCached } from '@/app/api/darwin/_lib/requireDarwinAdmin'
import { googleTilesConfigured } from '@/server/googleSatellite'

export const dynamic = 'force-dynamic'

/** Whether the Google satellite style is set up on this deploy. Editors only. */
export async function GET(request: Request) {
  const gate = await requireDarwinAdminCached(request)
  if (gate && !gate.ok) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  return NextResponse.json({ configured: googleTilesConfigured() }, { headers: { 'Cache-Control': 'private, no-store' } })
}
