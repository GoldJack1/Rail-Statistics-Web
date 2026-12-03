import { describe, expect, it } from 'vitest'
import { sortStopsByWttTime } from './wttOrder'
import type { WttTimed } from './wttOrder'

function call(name: string, times: Partial<WttTimed>): WttTimed & { name: string } {
  return { name, ...times }
}

describe('sortStopsByWttTime', () => {
  it('keeps a morning portion ahead of the evening terminus', () => {
    const ordered = sortStopsByWttTime([
      call('Bristol', { wtd: '12:32' }),
      call('Edinburgh', { wta: '19:11' }),
      call('Plymouth', { wtd: '10:27' }),
      call('Taunton', { wta: '11:51', wtd: '11:53' }),
      call('Bridgwater', { wtp: '12:01' }),
    ])
    expect(ordered.map((stop) => stop.name)).toEqual([
      'Plymouth',
      'Taunton',
      'Bridgwater',
      'Bristol',
      'Edinburgh',
    ])
  })

  it('keeps a sleeper running past 02:00 in departure order', () => {
    const ordered = sortStopsByWttTime([
      call('Inverness', { wta: '08:37' }),
      call('Preston', { wta: '00:30' }),
      call('Euston', { wtd: '21:15' }),
      call('Edinburgh', { wta: '04:40' }),
    ])
    expect(ordered.map((stop) => stop.name)).toEqual(['Euston', 'Preston', 'Edinburgh', 'Inverness'])
  })

  it('keeps an untimed pass after an origin that left a minute early', () => {
    const ordered = sortStopsByWttTime([
      call('Outwood', { atp: '12:48:58' }),
      call('Leeds', { wtd: '12:40', atd: '12:39' }),
      call('Holbeck Junction', { wtp: '12:42', atp: '12:42:39' }),
      call('Wakefield Westgate', { wta: '12:51', wtd: '12:53', ata: '12:52' }),
      call('Doncaster', { wta: '13:10', ata: '13:16' }),
    ])
    expect(ordered.map((stop) => stop.name)).toEqual([
      'Leeds',
      'Holbeck Junction',
      'Outwood',
      'Wakefield Westgate',
      'Doncaster',
    ])
  })
})

describe('a late or diverted train', () => {
  it('keeps describer steps in the order the train ran, not booked order', () => {
    const stops = [
      { id: 'NOT', wtd: '08:45', atd: '09:22' },
      { id: 'ALF', wta: '09:06', wtd: '09:07', ata: '09:46', atd: '09:47', actualSource: 'darwin' },
      { id: 'ILK', wtp: '09:34:26', atp: '09:34:26', actualSource: 'td' },
      { id: 'SHF', wta: '09:38', wtd: '09:43' },
      { id: 'DOR', wtp: '10:20:53', atp: '10:20:53', actualSource: 'td' },
    ]
    expect(sortStopsByWttTime(stops).map((s) => s.id)).toEqual(['NOT', 'ILK', 'ALF', 'SHF', 'DOR'])
  })
})
