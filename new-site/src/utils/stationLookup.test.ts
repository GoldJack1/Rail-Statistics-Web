import { describe, expect, it } from 'vitest'

import type { Station } from '@/types'
import { normaliseStationText, searchStations } from './stationLookup'

function station(name: string, crs: string, lat = 53.8, lng = -1.5, extra: Partial<Station> = {}): Station {
  return {
    id: `${crs}-${name}`,
    stationName: name,
    crsCode: crs,
    tiploc: null,
    latitude: lat,
    longitude: lng,
    country: 'England',
    county: null,
    toc: null,
    stnarea: null,
    yearlyPassengers: null,
    ...extra,
  }
}

const STATIONS: Station[] = [
  station('Leeds Bradford Airport', 'LBA'),
  station('Leeds', 'LDS', 53.795, -1.548, { county: 'West Yorkshire' }),
  station('Liverpool Lime Street', 'LIV', 53.4077, -2.9777),
  station('Liverpool Central', 'LVC', 53.4048, -2.9795),
  station('Liverpool South Parkway', 'LPY', 53.3584, -2.8892),
  station('Lime Street Low Level', 'XXX', 0, 0),
  station('Harrogate', 'HGT', 53.993, -1.537),
  station('Newcastle', 'NCL', 54.968, -1.617),
  station('Kirkham & Wesham', 'KKM', 53.78, -2.88),
]

describe('normaliseStationText', () => {
  it('lowercases, drops accents and punctuation, and a trailing station word', () => {
    expect(normaliseStationText('  Liverpool Lime Street Railway Station ')).toBe('liverpool lime street')
    expect(normaliseStationText('Leeds station')).toBe('leeds')
    expect(normaliseStationText('Kirkham & Wesham')).toBe('kirkham and wesham')
    expect(normaliseStationText('Zürich HB')).toBe('zurich hb')
  })

  it('keeps a name that is only the word station', () => {
    expect(normaliseStationText('station')).toBe('station')
  })
})

describe('searchStations', () => {
  it('puts the exact name before longer names that start with it', () => {
    const names = searchStations(STATIONS, 'leeds').map((h) => h.name)
    expect(names).toEqual(['Leeds', 'Leeds Bradford Airport'])
  })

  it('finds a full name typed in any case, with or without "station"', () => {
    expect(searchStations(STATIONS, 'LIVERPOOL LIME STREET')[0].crs).toBe('LIV')
    expect(searchStations(STATIONS, 'liverpool lime street station')[0].crs).toBe('LIV')
  })

  it('matches words by prefix, so a half-typed name works', () => {
    expect(searchStations(STATIONS, 'liv lime')[0].crs).toBe('LIV')
    expect(searchStations(STATIONS, 'lime st')[0].crs).toBe('LIV')
  })

  it('matches a three-letter CRS code before names that merely contain it', () => {
    const hits = searchStations(STATIONS, 'liv')
    expect(hits[0].crs).toBe('LIV')
    expect(hits.length).toBeGreaterThan(1)
  })

  it('handles an ampersand typed either way', () => {
    expect(searchStations(STATIONS, 'kirkham and wesham')[0].crs).toBe('KKM')
    expect(searchStations(STATIONS, 'kirkham & wesham')[0].crs).toBe('KKM')
  })

  it('leaves out a station with no usable pin', () => {
    expect(searchStations(STATIONS, 'lime street').map((h) => h.crs)).toEqual(['LIV'])
  })

  it('gives the pin, and a detail line to tell stations apart', () => {
    expect(searchStations(STATIONS, 'leeds')[0]).toMatchObject({
      lat: 53.795,
      lng: -1.548,
      detail: 'LDS · West Yorkshire',
    })
  })

  it('returns nothing for an empty or unmatched query', () => {
    expect(searchStations(STATIONS, '   ')).toEqual([])
    expect(searchStations(STATIONS, 'zzzz')).toEqual([])
  })

  it('lists a station once when two networks both carry it', () => {
    const doubled = [...STATIONS, station('Leeds', 'LDS', 53.795, -1.548, { id: 'copy' })]
    expect(searchStations(doubled, 'leeds').filter((h) => h.crs === 'LDS')).toHaveLength(1)
  })

  it('caps the list', () => {
    const many = Array.from({ length: 30 }, (_, i) => station(`Leeds Place ${i}`, 'ABC'.replace('C', String(i % 9))))
    expect(searchStations(many, 'leeds', 5)).toHaveLength(5)
  })
})
