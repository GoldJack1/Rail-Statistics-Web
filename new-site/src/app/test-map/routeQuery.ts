import { routeRequestBody, type RouteProfile } from '@/utils/railRoute'
import { stopMayReverse, type Stop } from './stops'

/** The router options on the page, as the fields hold them. */
export interface RouterOptions {
  profile: RouteProfile
  avoidHighspeed: boolean
  electrifiedOnly: boolean
  /** Top speed in km/h, as typed. Empty means no cap. */
  maxSpeed: string
  /** One of the gauges, 'narrow', or '' for any. */
  gauge: string
  /** One power system, or '' for any. */
  power: string
}

export const DEFAULT_ROUTER_OPTIONS: RouterOptions = {
  profile: 'train',
  avoidHighspeed: false,
  electrifiedOnly: false,
  maxSpeed: '',
  gauge: '',
  power: '',
}

/**
 * The request body for the stops and options, as a string, or null while there are fewer than two stops.
 * It is a pure function of its inputs, so a page can use it as the key of a request.
 */
export function buildRouteQuery(stops: Stop[], options: RouterOptions): string | null {
  if (stops.length < 2) return null
  const speed = Number.parseInt(options.maxSpeed, 10)
  return JSON.stringify(
    routeRequestBody({
      points: stops.map((stop): [number, number] => [Number(stop.lat.toFixed(6)), Number(stop.lng.toFixed(6))]),
      modes: stops.map((stop) => stop.mode),
      reverse: stops.map(stopMayReverse),
      profile: options.profile,
      filters: {
        avoidHighspeed: options.avoidHighspeed,
        maxSpeed: speed > 0 ? speed : 0,
        electrifiedOnly: options.electrifiedOnly,
        power: options.power ? [options.power] : [],
        gauge: options.gauge,
      },
    }),
  )
}
