'use client'

import { useEffect, useState } from 'react'

import { parseRouteResponse, type RouteResult } from '@/utils/railRoute'

/** A line from RSRailRouter, with the request that asked for it. */
export interface RouteResponse extends RouteResult {
  roundTripMs: number
  request: unknown
}

interface Answer {
  query: string
  data?: RouteResponse
  error?: string
}

export interface RouteRequestState {
  /** The line to show: the newest, or the last one while the next is on its way. Undefined with nothing to route. */
  route: RouteResponse | undefined
  /** The request the shown line answers. A new key means a new line. */
  routeKey: string | null
  loading: boolean
  error: string | undefined
}

const ROUTE_PATH = '/api/rs-rail-route'
/** A change of stops or options waits this long, so dragging a stop does not send a request for every pixel. */
const DEBOUNCE_MS = 150

/** Asks RSRailRouter for the route of a request body, and keeps the answer. `null` is nothing to ask. */
export function useRouteRequest(query: string | null): RouteRequestState {
  const [answer, setAnswer] = useState<Answer | null>(null)

  useEffect(() => {
    if (query === null) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const started = performance.now()
        const response = await fetch(ROUTE_PATH, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: query,
          signal: controller.signal,
        })
        const parsed = parseRouteResponse(await response.json().catch(() => null))
        if (controller.signal.aborted) return
        if ('error' in parsed) {
          setAnswer({ query, error: parsed.error })
        } else if (!response.ok) {
          setAnswer({ query, error: `The router answered ${response.status}` })
        } else {
          setAnswer({
            query,
            data: { ...parsed, roundTripMs: Math.round(performance.now() - started), request: JSON.parse(query) },
          })
        }
      } catch (caught) {
        if (controller.signal.aborted || (caught instanceof DOMException && caught.name === 'AbortError')) return
        setAnswer({ query, error: 'The request failed' })
      }
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  const current = answer && answer.query === query ? answer : null
  return {
    route: query === null ? undefined : current ? current.data : answer?.data,
    routeKey: query === null ? null : current ? current.query : (answer?.query ?? null),
    loading: query !== null && current === null,
    error: current?.error,
  }
}
