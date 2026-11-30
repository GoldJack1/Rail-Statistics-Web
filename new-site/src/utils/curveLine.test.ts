import { describe, expect, it } from 'vitest'
import { curveLine, type XY } from './curveLine'

describe('curveLine', () => {
  it('passes through every given point and adds points on a bend', () => {
    const line: XY[] = [[0, 0], [100, 0], [200, 10], [300, 40]]
    const out = curveLine(line)
    for (const p of line) expect(out.some((q) => q[0] === p[0] && q[1] === p[1])).toBe(true)
    expect(out.length).toBeGreaterThan(line.length)
  })
  it('leaves a straight line alone', () => {
    const line: XY[] = [[0, 0], [100, 0], [200, 0]]
    expect(curveLine(line)).toEqual(line)
  })
  it('keeps a sharp turn sharp', () => {
    const line: XY[] = [[0, 0], [100, 0], [100, 100]]
    const out = curveLine(line, { maxBreakDeg: 60 })
    expect(out.some((q) => q[0] === 100 && q[1] === 0)).toBe(true)
  })
  it('does not overshoot far from the mapped points', () => {
    const line: XY[] = [[0, 0], [20, 0], [40, 3], [60, 12], [80, 28]]
    const out = curveLine(line)
    for (const q of out) expect(Math.abs(q[1])).toBeLessThan(40)
    expect(out[0]).toEqual([0, 0])
    expect(out[out.length - 1]).toEqual([80, 28])
  })
})
