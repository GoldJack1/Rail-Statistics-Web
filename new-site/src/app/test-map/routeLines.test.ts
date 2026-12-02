import { describe, expect, it } from 'vitest'

import { routeLines, stopMarkers } from './routeLines'
import { mapStop, stationStop, stopOnPlatform } from './stops'
import type { RouteResponse } from './useRouteRequest'

const route = {
  coordinates: [[53, -1], [53.1, -1], [53.2, -1], [53.3, -1]],
  details: { electrified: [[0, 1, 'contact_line'], [1, 3, 'no']] },
} as unknown as RouteResponse

describe('routeLines', () => {
  it('is no lines without a route', () => {
    expect(routeLines(undefined, true)).toEqual([])
  })

  it('splits the route by electrification, each stretch with a casing', () => {
    const lines = routeLines(route, true)
    expect(lines).toHaveLength(2)
    expect(lines[0].coordinates).toHaveLength(2)
    expect(lines[1].coordinates).toHaveLength(3)
    expect(lines[0].colour).not.toBe(lines[1].colour)
    expect(lines.every((l) => l.casing)).toBe(true)
  })

  it('is one plain line when not coloured by electrification', () => {
    const lines = routeLines(route, false)
    expect(lines).toHaveLength(1)
    expect(lines[0].coordinates).toHaveLength(4)
  })
})

describe('stopMarkers', () => {
  it('numbers the stops from 1, and draws an exact stop strong', () => {
    const leeds = stationStop(1, { name: 'Leeds', lat: 53.79, lng: -1.54 })
    const platform = stopOnPlatform(leeds, { ref: '9B', lat: 53.794, lng: -1.547 })
    const markers = stopMarkers([leeds, mapStop(2, 53.9, -1.3), { ...platform, id: 3 }])
    expect(markers.map((m) => m.label)).toEqual(['1', '2', '3'])
    expect(markers.map((m) => m.strong)).toEqual([false, false, true])
    expect(markers.every((m) => m.draggable)).toBe(true)
    expect(markers[2].title).toContain('Leeds')
  })
})
