'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { railwayDaySecondsFromClock } from '../../../utils/railwayOperatingDayUk'
import {
  journeyMapStops,
  liveJourneyPosition,
  mappedRouteWaypoints,
  pointsOnTheLeg,
  tiplocsNeedingCoordinates,
  type RoutePlatform,
} from '../../../utils/serviceJourneyMap'
import { NO_SERVICE_ROUTE, watchServiceRoute, type ServiceRoute } from '../../../utils/serviceRoute'
import { fetchTiplocCoords, placedRouteStops, routeRequestBody } from '../../../utils/serviceRoutePrefetch'
import { useTocOperators } from '../../../hooks/useTocOperators'
import { resolveTocRouteColor } from '../../../utils/tocOperatorMap'
import type { ServiceDetail, ServiceStop } from '../../../types/darwin'
import type { Station } from '../../../types'
import { mapLocationBanner, portionBannerTitle, type MapLocationBanner } from './mapLocationBanner'
import { ServiceTracksMap, type BranchTrack } from './ServiceTracksMap'
import type { ServiceViewMode } from '../serviceViewMode'
import '@/components/darwin/callingPatternTones.css'
import './ServiceJourneyMap.css'

function londonNowRailwaySeconds(): number | null {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    hour12: false,
  }).formatToParts(new Date())
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || '00'
  return railwayDaySecondsFromClock(`${pick('hour')}:${pick('minute')}:${pick('second')}`)
}

export function ServiceJourneyMap({
  service,
  stations,
  extraStops = [],
  branches = [],
  onNominatimUsed,
  viewMode = 'detailed',
  routeMode = 'rail',
  adjustStops = false,
}: {
  service: ServiceDetail
  stations: Station[]
  extraStops?: ServiceStop[][]
  /** Other portions of a split, each with its own live position. */
  branches?: ServiceDetail[]
  /** A station coordinate was filled in from Nominatim. */
  onNominatimUsed?: () => void
  viewMode?: ServiceViewMode
  routeMode?: 'ours' | 'rail'
  adjustStops?: boolean
}) {
  const [banners, setBanners] = useState<MapLocationBanner[]>([])
  const [extraCoords, setExtraCoords] = useState<Record<string, { lat: number; lng: number }>>({})
  const [drawn, setDrawn] = useState<{ key: string; route: ServiceRoute } | null>(null)
  const [geoReady, setGeoReady] = useState(false)
  const nominatimTriedRef = useRef<string | null>(null)
  const bannerKeyRef = useRef('')
  const liveInputRef = useRef({
    self: {
      title: '',
      stops: service.stops || [],
      mapped: [] as ReturnType<typeof journeyMapStops>,
      location: service.location,
      cancelled: service.cancelled,
      neverRan: service.neverRan,
    },
    others: [] as Array<{
      title: string
      stops: ServiceStop[]
      mapped: ReturnType<typeof journeyMapStops>
      location: ServiceDetail['location']
      cancelled: boolean
      neverRan?: boolean
    }>,
  })
  const shellRef = useRef<HTMLDivElement>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [immersive, setImmersive] = useState(false)
  const { operators } = useTocOperators()
  const routeColor = useMemo(
    () => resolveTocRouteColor(operators, service.toc, service.tocName),
    [operators, service.toc, service.tocName],
  )
  const neededKey = useMemo(
    () => tiplocsNeedingCoordinates(
      [...(service.stops || []), ...extraStops.flat(), ...branches.flatMap((branch) => branch.stops || [])],
      stations,
    ).join('|'),
    [service.stops, stations, extraStops, branches],
  )

  const placed = useMemo(
    () => placedRouteStops(service.stops, stations, extraCoords),
    [service.stops, stations, extraCoords],
  )
  // The query service decides the route: platform rules, the road through each
  // station and the line itself. This is the request, and changes only when
  // a timing point moves or its booking does.
  const routeRequest = useMemo(() => routeRequestBody(placed, service.toc), [placed, service.toc])
  const route = drawn?.key === routeRequest ? drawn.route : NO_SERVICE_ROUTE
  const mapped = useMemo(
    () => placed.map((point) => {
      const platform = route.booked[String(point.index)]
      return platform ? { ...point, platform } : point
    }),
    [placed, route.booked],
  )
  const activePlatforms: Record<string, RoutePlatform> = route.platforms
  const extraRoutes = useMemo(
    () => extraStops
      .map((stops) => pointsOnTheLeg(
        journeyMapStops(stops, stations, extraCoords),
        (point) => !point.calling && !String(point.crs || '').trim(),
      ))
      .filter((points) => points.length >= 2),
    [extraStops, stations, extraCoords],
  )
  const extraMapped = useMemo(() => extraRoutes.flat(), [extraRoutes])
  const waypoints = useMemo(
    () => mappedRouteWaypoints(mapped, activePlatforms),
    [mapped, activePlatforms],
  )
  const extraWaypoints = useMemo(
    () => extraRoutes.map((points) => mappedRouteWaypoints(points)),
    [extraRoutes],
  )
  const branchTracks = useMemo<BranchTrack[]>(
    () => branches.flatMap((branch) => {
      const points = pointsOnTheLeg(
        journeyMapStops(branch.stops || [], stations, extraCoords),
        (point) => !point.calling && !String(point.crs || '').trim(),
      )
      if (points.length < 2) return []
      return [{
        rid: branch.rid,
        trainId: branch.trainId,
        stops: branch.stops || [],
        mapped: points,
        waypoints: mappedRouteWaypoints(points),
        location: branch.location,
      }]
    }),
    [branches, stations, extraCoords],
  )

  const missingStop = useMemo(() => {
    const placed = new Set(mapped.map((stop) => stop.index))
    return (service.stops || []).find((stop, index) => !placed.has(index) && stop.name && stop.tpl) ?? null
  }, [mapped, service.stops])

  useEffect(() => {
    liveInputRef.current = {
      self: {
        title: portionBannerTitle(service.trainId, service.stops || []),
        stops: service.stops || [],
        mapped,
        location: service.location,
        cancelled: service.cancelled,
        neverRan: service.neverRan,
      },
      others: branchTracks.flatMap((track) => {
        const branch = branches.find((svc) => svc.rid === track.rid)
        if (!branch) return []
        return [{
          title: portionBannerTitle(branch.trainId, branch.stops || []),
          stops: track.stops,
          mapped: track.mapped,
          location: track.location,
          cancelled: branch.cancelled,
          neverRan: branch.neverRan,
        }]
      }),
    }
  }, [service, mapped, branchTracks, branches])

  useEffect(() => {
    if (!neededKey) {
      setExtraCoords({})
      setGeoReady(true)
      return
    }
    const controller = new AbortController()
    let cancelled = false
    void fetchTiplocCoords(neededKey.split('|'), controller.signal)
      .then((coords) => {
        if (cancelled) return
        setExtraCoords(coords)
        setGeoReady(true)
      })
      .catch((error: unknown) => {
        if (cancelled || (error instanceof DOMException && error.name === 'AbortError')) return
        setExtraCoords({})
        setGeoReady(true)
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [neededKey])

  useEffect(() => {
    if (routeMode !== 'rail' || placed.length < 2) return
    let shown = false
    // The line may already be drawn: the calling pattern starts it. The first
    // line arrives quickly. The second has any point on the wrong track corrected.
    return watchServiceRoute(routeRequest, (line, final) => {
      if (!final) {
        if (line?.path) {
          shown = true
          setDrawn({ key: routeRequest, route: line })
        }
        return
      }
      // A corrected line that never arrives leaves the first line on the map.
      if (line?.path || !shown) setDrawn({ key: routeRequest, route: line ?? { ...NO_SERVICE_ROUTE, complete: true } })
    })
    // routeRequest is the content of placed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeRequest, routeMode])

  useEffect(() => {
    let raf = 0
    let lastCaptionAt = 0
    const tick = (ts: number) => {
      raf = window.requestAnimationFrame(tick)
      if (ts - lastCaptionAt < 400) return
      lastCaptionAt = ts
      const { self, others } = liveInputRef.current
      const rows = [self, ...others]
      const now = londonNowRailwaySeconds()
      const next = rows.flatMap((row) => {
        if (!row.mapped.length) return []
        const raw = liveJourneyPosition(row.stops, row.mapped, row.location, now)
        const banner = mapLocationBanner(row.stops, raw, { cancelled: row.cancelled, neverRan: row.neverRan })
        if (!banner) return []
        return [{ ...banner, title: rows.length > 1 ? row.title : undefined }]
      })
      const key = next.map((banner) => `${banner.title || ''}|${banner.tone}|${banner.text}`).join('\n')
      if (key !== bannerKeyRef.current) {
        bannerKeyRef.current = key
        setBanners(next)
      }
    }
    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
  }, [])

  useEffect(() => {
    const shell = shellRef.current
    if (!shell) return
    const sync = () => setFullscreen(document.fullscreenElement === shell)
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
    }
  }, [geoReady])

  useEffect(() => {
    document.documentElement.classList.toggle('svc-map-immersive', immersive)
    return () => document.documentElement.classList.remove('svc-map-immersive')
  }, [immersive])

  const missingName = missingStop?.name?.trim() ?? ''
  const missingKey = missingStop && missingName ? `${missingStop.tpl.trim().toUpperCase()}|${missingName}` : ''

  useEffect(() => {
    if (!geoReady || !missingKey) return
    const [tpl, name] = missingKey.split('|')
    if (!tpl || !name || nominatimTriedRef.current === tpl) return
    nominatimTriedRef.current = tpl
    const controller = new AbortController()
    let settled = false
    void fetch(`/api/nominatim-station?q=${encodeURIComponent(name)}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return null
        return (await response.json()) as { lat?: number | null; lng?: number | null }
      })
      .then((body) => {
        settled = true
        if (!body || body.lat == null || body.lng == null) return
        onNominatimUsed?.()
        setExtraCoords((current) => ({ ...current, [tpl]: { lat: body.lat as number, lng: body.lng as number } }))
      })
      .catch(() => {
        /* One lookup. A miss leaves the stop off the map. */
      })
    return () => {
      controller.abort()
      if (!settled) nominatimTriedRef.current = ''
    }
  }, [geoReady, missingKey])

  const expanded = fullscreen || immersive

  const toggleFullscreen = () => {
    const shell = shellRef.current
    if (!shell) return
    if (document.fullscreenElement === shell || immersive) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
      const webkitExit = (document as Document & { webkitExitFullscreen?: () => void }).webkitExitFullscreen
      webkitExit?.call(document)
      setImmersive(false)
      return
    }
    const webkitRequest = (shell as HTMLElement & { webkitRequestFullscreen?: () => void }).webkitRequestFullscreen
    let pending: Promise<void> | undefined = undefined
    try {
      if (typeof shell.requestFullscreen === 'function') pending = shell.requestFullscreen()
      else if (typeof webkitRequest === 'function') webkitRequest.call(shell)
      else {
        setImmersive(true)
        return
      }
    } catch {
      setImmersive(true)
      return
    }
    if (pending && typeof pending.then === 'function') {
      void pending.catch(() => setImmersive(true))
      return
    }
    window.setTimeout(() => {
      if (document.fullscreenElement !== shell) setImmersive(true)
    }, 80)
  }

  if (!geoReady && mapped.length < 1) {
    return <p className="edit-hint kb-source-hint">Plotting the route…</p>
  }

  if (mapped.length < 1) {
    return (
      <p className="edit-hint kb-source-hint">
        No mapped locations yet for this working.
      </p>
    )
  }

  return (
    <div className={immersive ? 'svc-journey-map svc-journey-map--immersive' : 'svc-journey-map'} ref={shellRef}>
      {banners.length ? (
        <div className="svc-journey-map__wheres">
          {banners.map((banner) => (
            <p
              key={banner.title || banner.text}
              className={`svc-journey-map__where svc-journey-map__where--${banner.tone}`}
              role="status"
            >
              {banner.title ? <span className="svc-journey-map__where-route">{banner.title}</span> : null}
              <span>{banner.text}</span>
            </p>
          ))}
        </div>
      ) : null}
      <div className="svc-journey-map__stage">
        <ServiceTracksMap
          waypoints={waypoints}
          extraWaypoints={extraWaypoints}
          branches={branchTracks}
          trainId={service.trainId}
          mapped={mapped}
          extraMapped={extraMapped}
          stops={service.stops}
          location={service.location}
          platforms={activePlatforms}
          stopMarks={route.marks}
          railPath={route.path}
          cancelledPaths={route.cancelledPaths}
          routeColor={routeColor}
          fullscreen={expanded}
          onToggleFullscreen={toggleFullscreen}
          callsOnly={viewMode === 'simple'}
          routeMode={routeMode}
          adjustStops={adjustStops}
        />
      </div>
    </div>
  )
}
