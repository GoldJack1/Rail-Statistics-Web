import { describe, expect, it } from 'vitest'
import { gateMidpoint, projectOnGate, type Gate } from './gateGeometry'

const straight: Gate = [[51.5, -0.1002], [51.5, -0.0998]]
const bent: Gate = [[51.5, -0.1002], [51.5, -0.1], [51.5004, -0.1]]

describe('gate geometry', () => {
  it('finds the middle of a two point line', () => {
    const mid = gateMidpoint(straight)
    expect(mid.lat).toBeCloseTo(51.5, 6)
    expect(mid.lng).toBeCloseTo(-0.1, 6)
  })

  it('finds the middle of a line that bends, by length', () => {
    // 14 m along the first leg, 44 m along the second: the middle is 29 m along, on the second leg.
    const mid = gateMidpoint(bent)
    expect(mid.lng).toBeCloseTo(-0.1, 6)
    expect(mid.lat).toBeGreaterThan(51.5)
    expect(mid.lat).toBeLessThan(51.5004)
  })

  it('keeps a dragged marker on the line, and inside its ends', () => {
    const on = projectOnGate({ lat: 51.5005, lng: -0.1001 }, straight)
    expect(on.lat).toBeCloseTo(51.5, 6)
    expect(on.lng).toBeCloseTo(-0.1001, 6)
    expect(projectOnGate({ lat: 51.5, lng: -0.2 }, straight).lng).toBeCloseTo(-0.1002, 6)
  })

  it('snaps to whichever leg of a bent line is nearest', () => {
    const on = projectOnGate({ lat: 51.5003, lng: -0.0999 }, bent)
    expect(on.lng).toBeCloseTo(-0.1, 6)
    expect(on.lat).toBeCloseTo(51.5003, 5)
  })
})
