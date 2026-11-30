import { NextRequest, NextResponse } from 'next/server'

import { fetchMarkerOverrides, lookupTiplocCoords } from '@/server/tiplocGeo'
import { resolveDarwinApiOrigin, resolveDarwinLiveApiOrigin } from '@/utils/darwinApiOrigin'
import { isBetaSite } from '@/utils/localDevFlags'
import { DARWIN_QUERY_ENV_COOKIE, parseDarwinQueryEnv } from '@/utils/darwinQueryEnvPreference'

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get('tpl') || ''
  const tiplocs = raw.split('|')
  const live = isBetaSite() && parseDarwinQueryEnv(request.cookies.get(DARWIN_QUERY_ENV_COOKIE)?.value) === 'live'
  const overrides = await fetchMarkerOverrides(
    live ? resolveDarwinLiveApiOrigin() : resolveDarwinApiOrigin(),
    process.env.DARWIN_API_KEY || '',
  )
  const coords = lookupTiplocCoords(tiplocs, overrides)
  // Netlify's edge cache varies route handlers on __nextDataReq and _rsc only,
  // so a public Cache-Control header serves one TIPLOC payload for every train.
  return NextResponse.json(
    { coords },
    {
      headers: {
        'Cache-Control': 'private, no-store',
        'CDN-Cache-Control': 'no-store',
        'Netlify-CDN-Cache-Control': 'no-store',
      },
    },
  )
}
