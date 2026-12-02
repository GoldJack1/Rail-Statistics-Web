import type { RailMapLine, RailMapMarker } from '@/components/maps/RailMap'
import { electrifiedColour, PLAIN_COLOUR } from './routeDisplay'
import type { RouteResponse } from './useRouteRequest'
import { stopName, type Stop } from './stops'

const CASING = '#ffffff'

/** The route as map lines: one stretch per electrification range, or one line when it is not coloured that way. */
export function routeLines(route: RouteResponse | undefined, colourByElectrification: boolean): RailMapLine[] {
  if (!route) return []
  const electrified = route.details.electrified
  if (colourByElectrification && electrified?.length) {
    return electrified.map(([from, to, value]) => ({
      coordinates: route.coordinates.slice(from, to + 1),
      colour: electrifiedColour(value),
      casing: CASING,
    }))
  }
  return [{ coordinates: route.coordinates, colour: PLAIN_COLOUR, casing: CASING }]
}

/** A numbered marker for each stop. An exact stop is drawn strong. */
export function stopMarkers(stops: Stop[]): RailMapMarker[] {
  return stops.map((stop, index) => ({
    id: stop.id,
    lat: stop.lat,
    lng: stop.lng,
    label: String(index + 1),
    strong: stop.mode === 'hard',
    draggable: true,
    title: `${stopName(stop)}: ${stop.mode === 'hard' ? 'exact' : 'soft'} stop. Click to switch, right-click to remove.`,
  }))
}
