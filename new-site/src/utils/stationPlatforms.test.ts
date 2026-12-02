import { describe, expect, it } from 'vitest'

import { comparePlatformRefs, parseStationPlatforms, platformsAtQuery } from './stationPlatforms'

describe('platformsAtQuery', () => {
  it('asks for every platform at a pin', () => {
    expect(platformsAtQuery(53.79489697, -1.547435079)).toBe('st~53.79489697~-1.547435079~*')
  })
})

describe('comparePlatformRefs', () => {
  it('sorts numbers before letters and 10 after 2', () => {
    const refs = ['10', '2', '11B', '1', '10A', 'A', '11A']
    expect([...refs].sort(comparePlatformRefs)).toEqual(['1', '2', '10', '10A', '11A', '11B', 'A'])
  })
})

describe('parseStationPlatforms', () => {
  it('uses the stand point when a platform has one', () => {
    const platforms = parseStationPlatforms({
      coords: {
        'st~3': { lat: 53.1, lng: -1.1, ends: [[0, 0], [0, 0]], stand: [53.2, -1.2] },
      },
    })
    expect(platforms).toEqual([{ ref: '3', lat: 53.2, lng: -1.2 }])
  })

  it('reads a stand given as an object, and falls back to the platform point', () => {
    const platforms = parseStationPlatforms({
      coords: {
        'st~1': { lat: 53.1, lng: -1.1, stand: { lat: 53.15, lng: -1.15 } },
        'st~2': { lat: 53.3, lng: -1.3 },
      },
    })
    expect(platforms).toEqual([
      { ref: '1', lat: 53.15, lng: -1.15 },
      { ref: '2', lat: 53.3, lng: -1.3 },
    ])
  })

  it('sorts naturally and drops other keys and entries with no point', () => {
    const platforms = parseStationPlatforms({
      coords: {
        'st~10': { lat: 1, lng: 1 },
        'st~2': { lat: 2, lng: 2 },
        'st~': { lat: 3, lng: 3 },
        'other~4': { lat: 4, lng: 4 },
        'st~5': { lat: 'x', lng: 5 },
        'st~6': null,
      },
    })
    expect(platforms.map((p) => p.ref)).toEqual(['2', '10'])
  })

  it('returns nothing for a missing or odd answer', () => {
    expect(parseStationPlatforms(null)).toEqual([])
    expect(parseStationPlatforms({})).toEqual([])
    expect(parseStationPlatforms({ coords: 'no' })).toEqual([])
  })
})
