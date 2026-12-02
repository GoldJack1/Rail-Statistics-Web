import { describe, expect, it } from 'vitest'

import {
  NO_FILTERS,
  parseRouteResponse,
  routeRequestBody,
  summariseElectrification,
  type RouteRequest,
} from './railRoute'

const request = (over: Partial<RouteRequest> = {}): RouteRequest => ({
  points: [
    [53.8, -1.5],
    [53.4, -2.9],
  ],
  modes: ['soft', 'hard'],
  profile: 'train',
  filters: { ...NO_FILTERS, avoidHighspeed: true, maxSpeed: 100 },
  ...over,
})

describe('routeRequestBody', () => {
  it('sends the stops, their modes, the profile and the filters', () => {
    expect(routeRequestBody(request())).toEqual({
      points: [
        [53.8, -1.5],
        [53.4, -2.9],
      ],
      modes: ['soft', 'hard'],
      profile: 'train',
      filters: { avoidHighspeed: true, maxSpeed: 100, electrifiedOnly: false, power: [], gauge: '' },
    })
  })

  it('sends where a train may reverse, only when it is given', () => {
    expect(routeRequestBody(request({ reverse: [false, true] }))).toMatchObject({ reverse: [false, true] })
    expect(routeRequestBody(request())).not.toHaveProperty('reverse')
  })

  it('leaves the filters out of every profile but train', () => {
    const body = routeRequestBody(request({ profile: 'tram' }))
    expect(body.profile).toBe('tram')
    expect(body).not.toHaveProperty('filters')
  })
})

describe('parseRouteResponse', () => {
  const good = {
    ready: true,
    coordinates: [
      [53.8, -1.5],
      [53.7, -1.6],
    ],
    snapped: [
      [53.8, -1.5],
      [53.7, -1.6],
    ],
    distanceM: 12345.6,
    durationS: 600,
    details: { electrified: [[0, 1, 'contact_line'], 'junk', [0, 'x', 'no']], max_speed: [[0, 1, 100]] },
    tookMs: 3.5,
    attribution: '© OpenStreetMap contributors',
  }

  it('reads the line, the stops as placed, the length, the time and the details', () => {
    const result = parseRouteResponse(good)
    if ('error' in result) throw new Error(result.error)
    expect(result.coordinates).toHaveLength(2)
    expect(result.snapped).toHaveLength(2)
    expect(result.distanceM).toBe(12345.6)
    expect(result.durationS).toBe(600)
    expect(result.tookMs).toBe(3.5)
    expect(result.details.electrified).toEqual([[0, 1, 'contact_line']])
    expect(result.details.max_speed).toEqual([[0, 1, 100]])
    expect(result.attribution).toContain('OpenStreetMap')
  })

  it("keeps the router's own reason when there is no route", () => {
    expect(parseRouteResponse({ ready: true, error: 'No route between stop 1 and stop 2' })).toEqual({
      error: 'No route between stop 1 and stop 2',
    })
  })

  it('is an error for an answer without a line', () => {
    expect(parseRouteResponse(null)).toEqual({ error: 'The router answered without a line' })
    expect(parseRouteResponse({ coordinates: [[1, 2]] })).toEqual({ error: 'The router answered without a line' })
    expect(parseRouteResponse({ coordinates: [[1, 2], ['x', 3]] })).toEqual({
      error: 'The router answered without a line',
    })
  })
})

describe('summariseElectrification', () => {
  // About 111 m per 0.001 degrees of latitude.
  const line: Array<[number, number]> = [
    [53.0, -1.0],
    [53.001, -1.0],
    [53.002, -1.0],
    [53.003, -1.0],
  ]

  it('adds up metres per kind from the ranges', () => {
    const summary = summariseElectrification(line, [
      [0, 1, 'contact_line'],
      [1, 3, 'no'],
    ])
    expect(summary.electrifiedM).toBeGreaterThan(100)
    expect(summary.electrifiedM).toBeLessThan(120)
    expect(summary.nonElectrifiedM).toBeGreaterThan(210)
    expect(summary.nonElectrifiedM).toBeLessThan(235)
    expect(summary.unknownM).toBe(0)
  })

  it('counts third rail as electrified and untagged as unknown', () => {
    const summary = summariseElectrification(line, [
      [0, 1, 'rail'],
      [1, 3, 'unknown'],
    ])
    expect(summary.electrifiedM).toBeGreaterThan(100)
    expect(summary.unknownM).toBeGreaterThan(210)
    expect(summariseElectrification(line, undefined)).toEqual({ electrifiedM: 0, nonElectrifiedM: 0, unknownM: 0 })
  })
})
