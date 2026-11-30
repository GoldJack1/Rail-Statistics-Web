import { describe, expect, it } from 'vitest'
import { gateMidpoint, projectOnGate, type Gate } from './gateGeometry'

const gate: Gate = [[51.5, -0.1002], [51.5, -0.0998]]

describe('gate geometry', () => {
  it('finds the middle of the line', () => {
    const mid = gateMidpoint(gate)
    expect(mid.lat).toBeCloseTo(51.5, 6)
    expect(mid.lng).toBeCloseTo(-0.1, 6)
  })

  it('keeps a dragged marker on the line, and inside its ends', () => {
    const on = projectOnGate({ lat: 51.5005, lng: -0.1001 }, gate)
    expect(on.lat).toBeCloseTo(51.5, 6)
    expect(on.lng).toBeCloseTo(-0.1001, 6)
    const past = projectOnGate({ lat: 51.5, lng: -0.2 }, gate)
    expect(past.lng).toBeCloseTo(-0.1002, 6)
  })
})
