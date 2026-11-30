import { describe, expect, it } from 'vitest'
import { smoothTrack } from './ourRail'

describe('smoothTrack', () => {
  it('keeps both ends and rounds a corner into a curve', () => {
    const flat = [-1.5, 53.8, -1.499, 53.8, -1.4985, 53.8003, -1.497, 53.8]
    const out = smoothTrack(flat)
    expect(out[0]).toEqual([-1.5, 53.8])
    expect(out[out.length - 1]).toEqual([-1.497, 53.8])
    expect(out.length).toBeGreaterThan(4)
  })
  it('leaves a two-point line alone', () => {
    expect(smoothTrack([-1.5, 53.8, -1.49, 53.8])).toEqual([[-1.5, 53.8], [-1.49, 53.8]])
  })
})
