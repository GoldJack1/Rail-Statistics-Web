import { describe, expect, it } from 'vitest'

import { historyFilter, lineFeatures, PRESENT_YEAR, showsToday } from './railOverlays'

describe('lineFeatures', () => {
  it('puts every casing before every line, in [lng, lat] order, so no casing covers a line', () => {
    const { features } = lineFeatures([
      { coordinates: [[53, -1], [54, -2]], colour: '#111', casing: '#fff' },
      { coordinates: [[55, -3], [56, -4]], colour: '#222', casing: '#fff' },
    ])
    expect(features.map((f) => f.properties.kind)).toEqual(['casing', 'casing', 'line', 'line'])
    expect(features[2].geometry.coordinates).toEqual([[-1, 53], [-2, 54]])
    expect(features[2].properties.colour).toBe('#111')
  })

  it('leaves out the casing of a line with none, and lines too short to draw', () => {
    const { features } = lineFeatures([
      { coordinates: [[53, -1], [54, -2]], colour: '#111' },
      { coordinates: [[53, -1]], colour: '#222', casing: '#fff' },
    ])
    expect(features.map((f) => f.properties.kind)).toEqual(['line'])
  })
})

describe('time', () => {
  it('shows today unless the map is set to an earlier year', () => {
    expect(showsToday({ mode: 'present' })).toBe(true)
    expect(showsToday({ mode: 'all' })).toBe(true)
    expect(showsToday({ mode: 'year', year: 1875 })).toBe(false)
    expect(showsToday({ mode: 'year', year: PRESENT_YEAR })).toBe(true)
  })

  it('filters historic lines by the year only in year mode', () => {
    expect(JSON.stringify(historyFilter({ mode: 'all' }))).not.toContain('start_decdate')
    const filter = JSON.stringify(historyFilter({ mode: 'year', year: 1875 }))
    expect(filter).toContain('start_decdate')
    expect(filter).toContain('end_decdate')
    expect(filter).toContain('1875')
  })
})
