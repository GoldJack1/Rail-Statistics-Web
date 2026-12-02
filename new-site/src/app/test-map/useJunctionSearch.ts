'use client'

import { useEffect, useState } from 'react'

import { fetchDarwin } from '@/utils/darwinReadyFetch'
import { junctionHits, parseJunctionLocations, parseTiplocCoords } from '@/utils/junctionLookup'
import type { StationHit } from '@/utils/stationLookup'

const MIN_QUERY = 2
/** A typed word waits this long before it is searched, so a name being typed is searched once. */
const DEBOUNCE_MS = 220
const MAX_HITS = 4
const NO_HITS: StationHit[] = []

interface Found {
  query: string
  hits: StationHit[]
}

/**
 * Junctions that match what is typed, from rail-core's location catalog. Each is given the coordinates the TIPLOC
 * geography holds, and one without a place on the map is left out. Empty while off, or while the search is out.
 */
export function useJunctionSearch(query: string, enabled: boolean): StationHit[] {
  const [found, setFound] = useState<Found | null>(null)
  const q = query.trim()

  useEffect(() => {
    if (!enabled || q.length < MIN_QUERY) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      let hits: StationHit[] = NO_HITS
      try {
        const response = await fetchDarwin(`/api/darwin/locations?q=${encodeURIComponent(q)}&kind=junction`, {
          signal: controller.signal,
        })
        const locations = response.ok ? parseJunctionLocations(await response.json()) : []
        if (locations.length) {
          const tiplocs = locations.map((location) => location.tiploc).join('|')
          const placed = await fetch(`/api/tiploc-coords?tpl=${encodeURIComponent(tiplocs)}`, { signal: controller.signal })
          hits = junctionHits(locations, parseTiplocCoords(placed.ok ? await placed.json() : null), MAX_HITS)
        }
      } catch {
        hits = NO_HITS
      }
      if (!controller.signal.aborted) setFound({ query: q, hits })
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [q, enabled])

  return enabled && found && found.query === q ? found.hits : NO_HITS
}
