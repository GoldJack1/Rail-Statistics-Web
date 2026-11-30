import { describe, expect, it } from 'vitest'
import { comparePlatformRefs } from './useStationPlatformEditor'

describe('comparePlatformRefs', () => {
  it('orders numbers numerically with lettered faces after their number', () => {
    const refs = ['10', '2', '0', '4A', '1', '4', '0C', '3', 'A', '9']
    expect([...refs].sort(comparePlatformRefs)).toEqual(['0', '0C', '1', '2', '3', '4', '4A', '9', '10', 'A'])
  })
})
