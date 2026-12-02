/**
 * Station name lookup for the Test-Map page: a typed name or CRS code to a station with
 * a pin to route from or to. It reads the stations the site has already loaded.
 */
import type { Station } from '@/types'
import { isValidStationCoordinate } from '@/utils/stationCoordinates'

export interface StationHit {
  id: string
  name: string
  crs: string
  lat: number
  lng: number
  /** A line to tell two stations of one name apart, for example the county. */
  detail: string
  /** A junction from the location catalog rather than one of our stations. Absent for a station. */
  kind?: 'junction'
}

/** Lowercase, accents and punctuation gone, and a trailing "railway station" dropped. */
export function normaliseStationText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/ (?:railway |rail )?station$/, '')
    .trim()
}

const EXACT_NAME = 1000
const EXACT_CRS = 950
const NAME_STARTS_WITH = 800
const WORD_STARTS_WITH = 650
const EVERY_WORD_PREFIX = 500
const EVERY_WORD_INSIDE = 300

function scoreName(name: string, query: string, tokens: string[]): number {
  if (name === query) return EXACT_NAME
  if (name.startsWith(query)) return NAME_STARTS_WITH
  if (` ${name}`.includes(` ${query}`)) return WORD_STARTS_WITH
  const words = name.split(' ')
  if (tokens.every((token) => words.some((word) => word.startsWith(token)))) return EVERY_WORD_PREFIX
  if (tokens.every((token) => name.includes(token))) return EVERY_WORD_INSIDE
  return 0
}

function describe(station: Station): string {
  return [station.crsCode, station.county || station.country].filter(Boolean).join(' · ')
}

/**
 * The best stations for what was typed, best first. A three-letter query also matches the
 * CRS code. A station with no usable pin is left out, as there is nothing to route to.
 */
export function searchStations(stations: Station[], rawQuery: string, limit = 8): StationHit[] {
  const query = normaliseStationText(rawQuery)
  if (!query) return []
  const tokens = query.split(' ')
  const crsQuery = /^[a-z]{3}$/.test(query) ? query.toUpperCase() : null

  const scored: Array<{ hit: StationHit; score: number; name: string }> = []
  const seen = new Set<string>()
  for (const station of stations) {
    if (!isValidStationCoordinate(station.latitude, station.longitude)) continue
    const name = normaliseStationText(station.stationName || '')
    if (!name) continue
    let score = scoreName(name, query, tokens)
    if (crsQuery && (station.crsCode || '').toUpperCase() === crsQuery) score = Math.max(score, EXACT_CRS)
    if (!score) continue
    // The same station can arrive from more than one network list.
    const key = `${(station.crsCode || '').toUpperCase()}|${name}`
    if (seen.has(key)) continue
    seen.add(key)
    scored.push({
      score,
      name,
      hit: {
        id: station.id,
        name: station.stationName,
        crs: (station.crsCode || '').toUpperCase(),
        lat: station.latitude,
        lng: station.longitude,
        detail: describe(station),
      },
    })
  }

  scored.sort((a, b) => b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name))
  return scored.slice(0, limit).map((entry) => entry.hit)
}
