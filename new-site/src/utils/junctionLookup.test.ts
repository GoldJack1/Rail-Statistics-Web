import { describe, expect, it } from 'vitest'

import { isJunctionName, junctionHits, parseJunctionLocations, parseTiplocCoords } from './junctionLookup'

describe('isJunctionName', () => {
  it('is true for a name that says junction', () => {
    for (const name of ['Apperley Junction', 'Leeds East Junction.', 'Dryclough Jn', 'Milner Royd Jcn', 'Colton JCT']) {
      expect(isJunctionName(name)).toBe(true)
    }
  })

  it('is false for a station, a signal, a siding or a depot', () => {
    for (const name of ['Leeds', 'Leeds Sig L3694', 'Neville Hill Up Sidings', 'Neville Hill Depot (Ews)', 'Whitehall Junction Sidings', 'Jnana Road']) {
      expect(isJunctionName(name)).toBe(false)
    }
    expect(isJunctionName(undefined)).toBe(false)
  })
})

describe('parseJunctionLocations', () => {
  it('keeps junctions without a station code and drops the rest', () => {
    const found = parseJunctionLocations({
      locations: [
        { tiploc: 'aperlyj', crs: '', name: 'Apperley Junction' },
        { tiploc: 'LEED929', crs: '', name: 'Leeds Sig L929' },
        { tiploc: 'LEEDS', crs: 'LDS', name: 'Leeds' },
        { tiploc: 'SHPJN', crs: 'SHY', name: 'Shipley Junction' },
        { tiploc: 'MRLNJN', name: 'Marsh Lane Junction Leeds' },
        { tiploc: '', name: 'Nameless Junction' },
      ],
    })
    expect(found).toEqual([
      { tiploc: 'APERLYJ', name: 'Apperley Junction' },
      { tiploc: 'MRLNJN', name: 'Marsh Lane Junction Leeds' },
    ])
  })

  it('handles an odd answer', () => {
    expect(parseJunctionLocations(null)).toEqual([])
    expect(parseJunctionLocations({ locations: 'no' })).toEqual([])
  })
})

describe('parseTiplocCoords', () => {
  it('reads [lat, lng] by TIPLOC and skips bad entries', () => {
    const coords = parseTiplocCoords({ coords: { APERLYJ: [53.83869, -1.68496], BAD: ['x', 1], ZERO: [0, 0], NOPE: null } })
    expect([...coords.keys()]).toEqual(['APERLYJ'])
    expect(coords.get('APERLYJ')).toEqual([53.83869, -1.68496])
    expect(parseTiplocCoords(null).size).toBe(0)
  })
})

describe('junctionHits', () => {
  const locations = [
    { tiploc: 'LEEDSWJ', name: 'Leeds West Junction' },
    { tiploc: 'NOWHERE', name: 'Nowhere Junction' },
    { tiploc: 'LEEDSEJ', name: 'Leeds East Junction.' },
  ]
  const coords = new Map<string, [number, number]>([
    ['LEEDSWJ', [53.792888, -1.555058]],
    ['LEEDSEJ', [53.794879, -1.542723]],
  ])

  it('gives a suggestion for each junction that has a place, in the server order', () => {
    const hits = junctionHits(locations, coords)
    expect(hits.map((h) => h.name)).toEqual(['Leeds West Junction', 'Leeds East Junction.'])
    expect(hits[0]).toMatchObject({ id: 'LEEDSWJ', crs: '', kind: 'junction', detail: 'Junction · LEEDSWJ', lat: 53.792888 })
  })

  it('stops at the limit', () => {
    expect(junctionHits(locations, coords, 1)).toHaveLength(1)
  })
})
