import { describe, expect, it } from 'vitest'

import { buildRouteQuery, DEFAULT_ROUTER_OPTIONS } from './routeQuery'
import { mapStop, stationStop, stopOnPlatform } from './stops'

const leeds = stationStop(1, { name: 'Leeds', lat: 53.79489697, lng: -1.547435079 })
const york = stationStop(2, { name: 'York', lat: 53.9578, lng: -1.093 })

describe('buildRouteQuery', () => {
  it('needs a start and an end', () => {
    expect(buildRouteQuery([], DEFAULT_ROUTER_OPTIONS)).toBeNull()
    expect(buildRouteQuery([leeds], DEFAULT_ROUTER_OPTIONS)).toBeNull()
  })

  it('asks for the stops in order with their modes, to six decimals', () => {
    const body = JSON.parse(buildRouteQuery([leeds, mapStop(3, 53.9, -1.3), york], DEFAULT_ROUTER_OPTIONS) ?? '')
    expect(body.points).toEqual([
      [53.794897, -1.547435],
      [53.9, -1.3],
      [53.9578, -1.093],
    ])
    expect(body.modes).toEqual(['soft', 'soft', 'soft'])
    expect(body.profile).toBe('train')
  })

  it('lets a train reverse at a station or platform, and not at a junction or a point on the map', () => {
    const junction = stationStop(4, { name: 'Apperley Junction', lat: 53.83869, lng: -1.68496, kind: 'junction' })
    const platform = stopOnPlatform(leeds, { ref: '9B', lat: 53.794472, lng: -1.547836 })
    const body = JSON.parse(buildRouteQuery([platform, junction, mapStop(5, 53.9, -1.3), york], DEFAULT_ROUTER_OPTIONS) ?? '')
    expect(body.modes).toEqual(['hard', 'soft', 'soft', 'soft'])
    expect(body.reverse).toEqual([true, false, false, true])
  })

  it('sends an exact platform stop as exact', () => {
    const platform = stopOnPlatform(leeds, { ref: '5', lat: 53.794629, lng: -1.548476 })
    const body = JSON.parse(buildRouteQuery([platform, york], DEFAULT_ROUTER_OPTIONS) ?? '')
    expect(body.modes).toEqual(['hard', 'soft'])
    expect(body.points[0]).toEqual([53.794629, -1.548476])
  })

  it('turns the fields into filters', () => {
    const body = JSON.parse(
      buildRouteQuery([leeds, york], {
        ...DEFAULT_ROUTER_OPTIONS,
        avoidHighspeed: true,
        maxSpeed: ' 120 ',
        power: '25kv',
        gauge: '1435',
      }) ?? '',
    )
    expect(body.filters).toEqual({ avoidHighspeed: true, maxSpeed: 120, electrifiedOnly: false, power: ['25kv'], gauge: '1435' })
  })

  it('treats a speed that is not a number as no cap, and leaves filters off other profiles', () => {
    const capped = JSON.parse(buildRouteQuery([leeds, york], { ...DEFAULT_ROUTER_OPTIONS, maxSpeed: 'fast' }) ?? '')
    expect(capped.filters.maxSpeed).toBe(0)
    const tram = JSON.parse(buildRouteQuery([leeds, york], { ...DEFAULT_ROUTER_OPTIONS, profile: 'tram' }) ?? '')
    expect(tram.profile).toBe('tram')
    expect(tram).not.toHaveProperty('filters')
  })

  it('gives the same text for the same inputs, so it can key a request', () => {
    expect(buildRouteQuery([leeds, york], DEFAULT_ROUTER_OPTIONS)).toBe(buildRouteQuery([leeds, york], DEFAULT_ROUTER_OPTIONS))
    expect(buildRouteQuery([leeds, york], DEFAULT_ROUTER_OPTIONS)).not.toBe(buildRouteQuery([york, leeds], DEFAULT_ROUTER_OPTIONS))
  })
})
