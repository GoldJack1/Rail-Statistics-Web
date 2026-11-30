import { describe, expect, it } from 'vitest'
import { junctionEdits, linkedVertices, metresPerPixel, snapToTracks, type SnapLine } from './trackSnap'

const line: SnapLine = { id: 'A', points: [[53.8, -1.5], [53.8, -1.499], [53.8, -1.498]] }

describe('snapToTracks', () => {
  it('snaps a point near a vertex onto that vertex', () => {
    const at = { lat: 53.800005, lng: -1.499001 }
    const snapped = snapToTracks(at, [line], 17)
    expect(snapped?.kind).toBe('vertex')
    expect(snapped?.lat).toBe(53.8)
    expect(snapped?.lng).toBe(-1.499)
  })

  it('snaps onto the line between vertices, so a new end meets the old track', () => {
    const at = { lat: 53.80002, lng: -1.4995 }
    const snapped = snapToTracks(at, [line], 18)
    expect(snapped?.kind).toBe('edge')
    expect(snapped?.lat).toBeCloseTo(53.8, 6)
    expect(snapped?.lng).toBeCloseTo(-1.4995, 6)
  })

  it('leaves a point alone when no track is close, and skips the line being edited or hidden', () => {
    expect(snapToTracks({ lat: 53.81, lng: -1.499 }, [line], 17)).toBeNull()
    expect(snapToTracks({ lat: 53.8, lng: -1.499 }, [line], 17, 'A')).toBeNull()
    expect(snapToTracks({ lat: 53.8, lng: -1.499 }, [{ ...line, hidden: true }], 17)).toBeNull()
  })

  it('reaches further when zoomed out', () => {
    const at = { lat: 53.8001, lng: -1.4995 }
    expect(snapToTracks(at, [line], 19)).toBeNull()
    expect(snapToTracks(at, [line], 15)).not.toBeNull()
    expect(metresPerPixel(53.8, 15)).toBeGreaterThan(metresPerPixel(53.8, 19))
  })
})

describe('junctionEdits', () => {
  it('adds a point to the old line where a new track ends partway along it', () => {
    const branch: Array<[number, number]> = [[53.8, -1.4995], [53.801, -1.4995]]
    const edits = junctionEdits(branch, [line], 'NEW')
    expect(Object.keys(edits)).toEqual(['A'])
    expect(edits.A).toHaveLength(4)
    expect(edits.A[1]).toEqual([53.8, -1.4995])
  })

  it('does nothing when the end already sits on a point, or on no line', () => {
    expect(junctionEdits([[53.8, -1.499], [53.801, -1.499]], [line], 'NEW')).toEqual({})
    expect(junctionEdits([[53.9, -1.4], [53.91, -1.4]], [line], 'NEW')).toEqual({})
  })
})

describe('linkedVertices', () => {
  it('finds other lines that meet at a point, by line and point', () => {
    const next: SnapLine = { id: 'B', points: [[53.8, -1.498], [53.801, -1.497]] }
    const far: SnapLine = { id: 'C', points: [[53.9, -1.5], [53.91, -1.5]] }
    expect(linkedVertices([53.8, -1.498], [line, next, far], 'A')).toEqual([{ id: 'B', index: 0 }])
    expect(linkedVertices([53.8, -1.498], [line, next, far], 'B')).toEqual([{ id: 'A', index: 2 }])
  })

  it('ignores hidden lines and points that only pass close', () => {
    const near: SnapLine = { id: 'B', points: [[53.80003, -1.498]] }
    expect(linkedVertices([53.8, -1.498], [{ ...near, hidden: true }], 'A')).toEqual([])
    expect(linkedVertices([53.8, -1.498], [near], 'A')).toEqual([])
  })

  it('does not snap to lines it is told to skip', () => {
    expect(snapToTracks({ lat: 53.8, lng: -1.499 }, [line], 17, new Set(['A']))).toBeNull()
  })
})
