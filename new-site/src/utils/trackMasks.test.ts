import { beforeEach, describe, expect, it } from 'vitest'
import { clipLineByMasks, hasTrackMasks, setTrackMasks } from './trackMasks'

const asLatLng = (p: [number, number]): [number, number] => p

describe('clipLineByMasks', () => {
  beforeEach(() => setTrackMasks([]))

  it('leaves a line alone when there is nothing masked', () => {
    const line: Array<[number, number]> = [[53.8, -1.5], [53.8, -1.499]]
    expect(hasTrackMasks()).toBe(false)
    expect(clipLineByMasks(line, asLatLng)).toEqual([line])
  })

  it('takes out the stretch that runs along masked track and keeps the rest', () => {
    setTrackMasks([[[53.8, -1.4995], [53.8, -1.4975]]])
    const line: Array<[number, number]> = [
      [53.8, -1.5002], [53.8, -1.4999], // clear
      [53.8, -1.4994], [53.8, -1.4985], [53.8, -1.4976], // on the old track
      [53.8, -1.4970], [53.8, -1.4967], // clear
    ]
    const runs = clipLineByMasks(line, asLatLng)
    expect(runs).toHaveLength(2)
    expect(runs[0]).toEqual([[53.8, -1.5002], [53.8, -1.4999]])
    expect(runs[1]).toEqual([[53.8, -1.4970], [53.8, -1.4967]])
  })

  it('drops a line that is entirely on masked track, and ignores track that only runs near', () => {
    setTrackMasks([[[53.8, -1.5], [53.8, -1.497]]])
    expect(clipLineByMasks([[53.8, -1.4995], [53.8, -1.4985], [53.8, -1.4975]] as Array<[number, number]>, asLatLng)).toEqual([])
    const beside: Array<[number, number]> = [[53.8003, -1.4995], [53.8003, -1.4975]]
    expect(clipLineByMasks(beside, asLatLng)).toEqual([beside])
  })
})
