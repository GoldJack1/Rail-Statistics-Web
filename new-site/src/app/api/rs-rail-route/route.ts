import { NextRequest, NextResponse } from 'next/server'

import { isLocalDarwinOrigin, resolveDarwinApiOrigin } from '@/utils/darwinApiOrigin'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

/** `npm run rs-rail-router` in rail-core starts this. */
const LOCAL_ROUTER_ORIGIN = 'http://127.0.0.1:4101'
const MAX_BODY_CHARS = 64_000
const TIMEOUT_MS = 20_000

/**
 * Where RSRailRouter is. RS_RAIL_ROUTER_ORIGIN names it. Without that, `next dev` uses the
 * router running on this machine, and a deployed site uses the same query server as the rest of the site.
 */
function routerOrigin(): string {
  const named = process.env.RS_RAIL_ROUTER_ORIGIN?.trim()
  if (named) return named.replace(/\/$/, '')
  return process.env.NODE_ENV === 'development' ? LOCAL_ROUTER_ORIGIN : resolveDarwinApiOrigin()
}

/**
 * RSRailRouter lives in rail-core (`src/rs-rail-router`). This only passes a request to it and its answer back,
 * so no routing decision is made in the site.
 */
export async function POST(request: NextRequest) {
  const body = await request.text()
  if (body.length > MAX_BODY_CHARS) {
    return NextResponse.json({ error: 'The request is too large' }, { status: 413 })
  }

  const origin = routerOrigin()
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' }
  const apiKey = process.env.DARWIN_API_KEY
  if (apiKey && !isLocalDarwinOrigin(origin)) headers['X-API-Key'] = apiKey

  try {
    const upstream = await fetch(`${origin}/api/rs-rail-route`, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
    const text = await upstream.text()
    return new NextResponse(text, {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError'
    return NextResponse.json(
      {
        error: timedOut
          ? 'RSRailRouter did not answer in time'
          : 'RSRailRouter is not running. In rail-core, run: npm run rs-rail-router',
      },
      { status: 503 },
    )
  }
}
