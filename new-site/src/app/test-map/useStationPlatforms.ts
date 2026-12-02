'use client'

import { useEffect, useState } from 'react'

import { fetchDarwin } from '@/utils/darwinReadyFetch'
import { parseStationPlatforms, platformsAtQuery, type StationPlatform } from '@/utils/stationPlatforms'

export type StationPin = { lat: number; lng: number }

export type PlatformsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; platforms: StationPlatform[] }
  | { status: 'error' }

interface Loaded {
  key: string
  platforms: StationPlatform[] | null
}

const keyOf = (pin: StationPin) => `${pin.lat},${pin.lng}`

/**
 * Every platform the query server has mapped at a station pin. Each pin is fetched once
 * and kept, so switching a stop back to a station already seen does not ask again.
 */
export function useStationPlatforms(pin: StationPin | null | undefined): PlatformsState {
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({})
  const lat = pin?.lat
  const lng = pin?.lng
  const key = lat == null || lng == null ? null : keyOf({ lat, lng })
  const known = key ? loaded[key] : undefined

  useEffect(() => {
    if (lat == null || lng == null || !key || known) return
    const controller = new AbortController()
    void (async () => {
      let platforms: StationPlatform[] | null = null
      try {
        const response = await fetchDarwin(`/api/darwin/platforms?at=${encodeURIComponent(platformsAtQuery(lat, lng))}`, {
          signal: controller.signal,
        })
        if (response.ok) platforms = parseStationPlatforms(await response.json())
      } catch {
        platforms = null
      }
      if (controller.signal.aborted) return
      setLoaded((prev) => ({ ...prev, [key]: { key, platforms } }))
    })()
    return () => controller.abort()
  }, [lat, lng, key, known])

  if (!key) return { status: 'idle' }
  if (!known) return { status: 'loading' }
  return known.platforms ? { status: 'ready', platforms: known.platforms } : { status: 'error' }
}
