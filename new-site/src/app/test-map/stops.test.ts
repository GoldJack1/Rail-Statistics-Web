import { describe, expect, it } from 'vitest'

import { MAX_POINTS } from '@/utils/railRoute'
import {
  appendStop,
  insertViaStop,
  mapStop,
  moveVia,
  placeStop,
  removeStop,
  stationStop,
  stopAtStation,
  stopMayReverse,
  stopMoved,
  stopName,
  stopOnPlatform,
  stopRole,
  updateStop,
  type Stop,
} from './stops'

const at = (id: number, name: string): Stop => stationStop(id, { name, lat: 53 + id / 100, lng: -1 - id / 100 })
const names = (stops: Stop[]) => stops.map((s) => s.label ?? '?')

describe('a stop', () => {
  it('is named by its station and platform, or its coordinates when placed by hand', () => {
    expect(stopName(at(1, 'Leeds'))).toBe('Leeds')
    expect(stopName(stopOnPlatform(at(1, 'Leeds'), { ref: '5', lat: 53.1, lng: -1.1 }))).toBe('Leeds · Platform 5')
    expect(stopName(mapStop(2, 53.123456, -1.5))).toBe('53.12346, -1.50000')
  })

  it('goes exact on a platform, and back to soft at its station for any platform', () => {
    const leeds = at(1, 'Leeds')
    const platform = stopOnPlatform(leeds, { ref: '5', lat: 53.5, lng: -1.5 })
    expect(platform).toMatchObject({ lat: 53.5, lng: -1.5, mode: 'hard', platform: '5' })
    expect(platform.pin).toEqual(leeds.pin)
    const back = stopAtStation(platform)
    expect(back).toMatchObject({ lat: leeds.lat, lng: leeds.lng, mode: 'soft', platform: undefined, label: 'Leeds' })
  })

  it('forgets its station and platform when it is dragged', () => {
    const moved = stopMoved(stopOnPlatform(at(1, 'Leeds'), { ref: '5', lat: 53.5, lng: -1.5 }), 54, -2)
    expect(moved).toMatchObject({ lat: 54, lng: -2, mode: 'hard', label: undefined, pin: undefined, platform: undefined })
  })

  it('is a soft stop with no pin when it is a junction, so it has no platforms', () => {
    const junction = stationStop(7, { name: 'Apperley Junction', lat: 53.83869, lng: -1.68496, kind: 'junction' })
    expect(junction).toMatchObject({ mode: 'soft', label: 'Apperley Junction', junction: true })
    expect(junction.pin).toBeUndefined()
    expect(stopName(junction)).toBe('Apperley Junction')
    // Dragging it makes it a point on the map.
    expect(stopMoved(junction, 53.9, -1.7)).toMatchObject({ junction: undefined, label: undefined, mode: 'hard' })
    // A station is not a junction.
    expect(at(1, 'Leeds').junction).toBeUndefined()
  })

  it('may be reversed at when it is a station or platform, not a junction or a point on the map', () => {
    expect(stopMayReverse(at(1, 'Leeds'))).toBe(true)
    expect(stopMayReverse(stopOnPlatform(at(1, 'Leeds'), { ref: '9B', lat: 53.5, lng: -1.5 }))).toBe(true)
    expect(stopMayReverse(stationStop(2, { name: 'Apperley Junction', lat: 1, lng: 1, kind: 'junction' }))).toBe(false)
    expect(stopMayReverse(mapStop(3, 53.9, -1.3))).toBe(false)
    expect(stopMayReverse(stopMoved(at(1, 'Leeds'), 54, -2))).toBe(false)
  })

  it('is the start, a via or the end by where it sits', () => {
    expect([0, 1, 2].map((i) => stopRole(i, 3))).toEqual(['from', 'via', 'to'])
    expect([0, 1].map((i) => stopRole(i, 2))).toEqual(['from', 'to'])
    expect(stopRole(0, 1)).toBe('from')
    expect([0, 1, 2, 3].map((i) => stopRole(i, 4))).toEqual(['from', 'via', 'via', 'to'])
  })
})

describe('the stop list', () => {
  const [a, b, c, d] = [at(1, 'A'), at(2, 'B'), at(3, 'C'), at(4, 'D')]

  it('places a stop on the one there, or on the end when the list is not that long', () => {
    expect(names(placeStop([], 0, a))).toEqual(['A'])
    expect(names(placeStop([a], 1, b))).toEqual(['A', 'B'])
    expect(names(placeStop([a, b], 1, c))).toEqual(['A', 'C'])
    expect(names(placeStop([a, b, c], 0, d))).toEqual(['D', 'B', 'C'])
  })

  it('appends a stop so the old end becomes a via', () => {
    expect(names(appendStop([a, b], c))).toEqual(['A', 'B', 'C'])
    expect(stopRole(1, 3)).toBe('via')
  })

  it('puts a via just before the end, and waits for a start and an end', () => {
    expect(names(insertViaStop([a, b], c))).toEqual(['A', 'C', 'B'])
    expect(names(insertViaStop([a, b, c], d))).toEqual(['A', 'B', 'D', 'C'])
    expect(insertViaStop([a], b)).toEqual([a])
    expect(insertViaStop([], b)).toEqual([])
  })

  it('is never longer than the router takes', () => {
    const full = Array.from({ length: MAX_POINTS }, (_, i) => at(i + 1, `S${i}`))
    expect(appendStop(full, d)).toBe(full)
    expect(insertViaStop(full, d)).toBe(full)
    expect(placeStop(full, full.length, d)).toBe(full)
    expect(names(placeStop(full, 0, d))[0]).toBe('D')
  })

  it('removes a stop by id', () => {
    expect(names(removeStop([a, b, c], 2))).toEqual(['A', 'C'])
    expect(removeStop([a, b], 99)).toEqual([a, b])
  })

  it('moves a via among the vias and never moves the start or the end', () => {
    const list = [a, b, c, d]
    expect(names(moveVia(list, 2, 1))).toEqual(['A', 'C', 'B', 'D'])
    expect(names(moveVia(list, 3, -1))).toEqual(['A', 'C', 'B', 'D'])
    // B is the first via and C the last: neither can go past the ends.
    expect(moveVia(list, 2, -1)).toBe(list)
    expect(moveVia(list, 3, 1)).toBe(list)
    // The start and the end do not move.
    expect(moveVia(list, 1, 1)).toBe(list)
    expect(moveVia(list, 4, -1)).toBe(list)
    expect(moveVia(list, 99, 1)).toBe(list)
  })

  it('changes one stop and leaves the rest', () => {
    const next = updateStop([a, b], 2, (stop) => ({ ...stop, mode: 'hard' }))
    expect(next[0]).toBe(a)
    expect(next[1].mode).toBe('hard')
  })
})
