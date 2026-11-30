import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/utils/adminIdToken', () => ({ adminIdToken: async () => '' }))
const fetchDarwin = vi.fn()
vi.mock('@/utils/darwinReadyFetch', () => ({ fetchDarwin: (...args: unknown[]) => fetchDarwin(...args) }))

import { useLiveMarkers } from './useLiveMarkers'

const bounds = { west: -1.8, south: 53.7, east: -1.7, north: 53.8 }
const imported = { id: 'RPLYJN', lat: 53.783747, lng: -1.748851, name: 'Ripley Junction', kind: 'junction', source: 'imported' }

function respond(markers: unknown[]) {
  return { ok: true, json: async () => ({ markers }) }
}

describe('useLiveMarkers save', () => {
  const posts: Array<{ url: string; body: Record<string, unknown> }> = []

  beforeEach(() => {
    posts.length = 0
    fetchDarwin.mockReset()
    fetchDarwin.mockResolvedValue(respond([imported]))
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      posts.push({ url, body: JSON.parse(String(init?.body ?? '{}')) })
      return { ok: true, json: async () => ({ saved: 1, mirrored: 1 }) }
    }))
  })

  it('saves a marker that was moved and then given a line across the tracks', async () => {
    const { result } = renderHook(() => useLiveMarkers())
    await act(async () => {
      await result.current.load(bounds, 15)
    })
    act(() => result.current.setSelectedId('RPLYJN'))
    act(() => result.current.edit('RPLYJN', { lat: 53.7839, lng: -1.7489 }))
    const gate: Array<[number, number]> = [[53.7838, -1.7491], [53.7840, -1.7487], [53.7841, -1.7485]]
    act(() => result.current.edit('RPLYJN', { gate, lat: 53.784, lng: -1.7487 }))
    expect(result.current.selected?.changed).toBe(true)
    await act(async () => {
      await result.current.saveSelected()
    })
    expect(posts).toHaveLength(1)
    const point = (posts[0].body.points as Array<Record<string, unknown>>)[0]
    expect(point.id).toBe('RPLYJN')
    expect(point.lat).toBe(53.784)
    expect(point.gate).toEqual(gate)
  })

  it('keeps an unsaved edit when the map reloads its markers', async () => {
    const { result } = renderHook(() => useLiveMarkers())
    await act(async () => {
      await result.current.load(bounds, 15)
    })
    act(() => result.current.setSelectedId('RPLYJN'))
    act(() => result.current.edit('RPLYJN', { lat: 53.79, lng: -1.74 }))
    await act(async () => {
      await result.current.load(bounds, 15)
    })
    expect(result.current.selected?.lat).toBe(53.79)
    expect(result.current.selected?.changed).toBe(true)
  })
})
