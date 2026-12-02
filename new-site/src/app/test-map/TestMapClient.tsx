'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

import { RailMap, DEFAULT_RAIL_MAP_SETTINGS, type RailMapHandle } from '@/components/maps/RailMap'
import { useStations } from '@/hooks/useStations'
import MapOptionsSection, { type MapOptions } from './MapOptionsSection'
import ResultSection from './ResultSection'
import RouteSection from './RouteSection'
import RouterOptionsSection from './RouterOptionsSection'
import { buildRouteQuery, DEFAULT_ROUTER_OPTIONS, type RouterOptions } from './routeQuery'
import { routeLines, stopMarkers } from './routeLines'
import { useRouteRequest } from './useRouteRequest'
import { useStops } from './useStops'
import './TestMap.css'

/**
 * Try RSRailRouter, the Rail Statistics rail router, on a map: pick a start, any vias and an end from our
 * stations and platforms, and see the line it draws. The routing is in rail-core; this page only asks.
 */
export default function TestMapClient() {
  const { stations, loading: stationsLoading } = useStations()
  const { stops, fitSignal, actions } = useStops()
  const [routerOptions, setRouterOptions] = useState<RouterOptions>(DEFAULT_ROUTER_OPTIONS)
  const [mapOptions, setMapOptions] = useState<MapOptions>({ ...DEFAULT_RAIL_MAP_SETTINGS, colourByElectrification: true })

  const query = useMemo(() => buildRouteQuery(stops, routerOptions), [stops, routerOptions])
  const { route, routeKey, loading, error } = useRouteRequest(query)

  const lines = useMemo(() => routeLines(route, mapOptions.colourByElectrification), [route, mapOptions.colourByElectrification])
  const markers = useMemo(() => stopMarkers(stops), [stops])

  // Frame a new line when a stop was added or chosen. Not when one was dragged or switched, which would jump the map.
  const mapRef = useRef<RailMapHandle>(null)
  const framed = useRef({ routeKey: null as string | null, stops: -1, signal: -1 })
  useEffect(() => {
    if (!route) {
      framed.current = { routeKey: null, stops: -1, signal: -1 }
      return
    }
    const last = framed.current
    if (routeKey !== last.routeKey && (fitSignal !== last.signal || stops.length !== last.stops)) {
      mapRef.current?.fitTo(route.coordinates)
      framed.current = { routeKey, stops: stops.length, signal: fitSignal }
    } else {
      framed.current = { ...last, routeKey }
    }
  }, [route, routeKey, fitSignal, stops.length])

  return (
    <div className="test-map-page">
      <aside className="test-map-panel" aria-label="Test-Map controls">
        <header className="test-map-panel__header">
          <h1>Test-Map</h1>
          <p>
            Route between stations with RSRailRouter, the Rail Statistics rail router, built from OpenStreetMap rail
            data. Pick a start, any vias and an end, or click the map.
          </p>
        </header>

        <RouteSection stops={stops} stations={stations} stationsLoading={stationsLoading} actions={actions} />
        <RouterOptionsSection
          options={routerOptions}
          onChange={(patch) => setRouterOptions((current) => ({ ...current, ...patch }))}
        />
        <MapOptionsSection options={mapOptions} onChange={(patch) => setMapOptions((current) => ({ ...current, ...patch }))} />
        <ResultSection route={route} loading={loading} error={error} stopCount={stops.length} />
      </aside>

      <div className="test-map-canvas">
        <RailMap
          settings={mapOptions}
          lines={lines}
          markers={markers}
          handle={mapRef}
          onMapClick={actions.addFromMap}
          onMarkerMoved={(id, lat, lng) => actions.dragTo(Number(id), lat, lng)}
          onMarkerClick={(id) => actions.toggleMode(Number(id))}
          onMarkerContextMenu={(id) => actions.remove(Number(id))}
        />
      </div>
    </div>
  )
}
