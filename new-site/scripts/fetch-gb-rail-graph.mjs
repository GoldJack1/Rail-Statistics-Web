/**
 * Download every running line in Great Britain and Northern Ireland from
 * OpenStreetMap and write the compact line file the Tracks map routes on.
 *
 *   node scripts/fetch-gb-rail-graph.mjs [cacheDir]
 *
 * Kept: every railway=rail and railway=preserved way, so heritage lines,
 * sidings, yards, spurs, crossovers and industrial track are all in.
 * Left out: old and closed lines (disused, abandoned, razed, construction).
 * Each tile is saved in the cache directory, so a failed run carries on.
 */
import fs from 'node:fs'
import path from 'node:path'

const cacheDir = path.resolve(process.argv[2] || '.cache/overpass-rail')
fs.mkdirSync(cacheDir, { recursive: true })

// Tiles of 0.5 by 0.75 degrees over the whole country.
const SOUTH = 49.9
const NORTH = 60.9
const WEST = -8.3
const EAST = 1.9
const STEP_LAT = 0.5
const STEP_LON = 0.75

const headers = {
  'Content-Type': 'application/x-www-form-urlencoded',
  'User-Agent': 'RailStatisticsWebsite/1.0 (+https://railstatistics.co.uk)',
}
const endpoints = ['https://overpass.openstreetmap.fr/api/interpreter', 'https://overpass-api.de/api/interpreter']

function query(s, w, n, e) {
  const box = `${s},${w},${n},${e}`
  return `[out:json][timeout:120];
way["railway"~"^(rail|preserved)$"](${box});
out tags geom;`
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function fetchTile(file, s, w, n, e) {
  if (fs.existsSync(file)) return
  for (let attempt = 1; attempt <= 6; attempt++) {
    const url = endpoints[(attempt - 1) % endpoints.length]
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: 'data=' + encodeURIComponent(query(s, w, n, e)),
        signal: AbortSignal.timeout(180000),
      })
      if (res.ok) {
        const text = await res.text()
        JSON.parse(text)
        fs.writeFileSync(file, text)
        return
      }
      console.log('  retry', res.status, url)
    } catch (error) {
      console.log('  retry', String(error).slice(0, 80))
    }
    await sleep(5000 * attempt)
  }
  throw new Error(`Overpass failed for ${file}`)
}

let tiles = 0
for (let s = SOUTH; s < NORTH; s += STEP_LAT) {
  for (let w = WEST; w < EAST; w += STEP_LON) {
    const name = `${s.toFixed(2)}_${w.toFixed(2)}.json`
    await fetchTile(path.join(cacheDir, name), s, w, s + STEP_LAT, w + STEP_LON)
    tiles++
    await sleep(300)
  }
  console.log('lat', s.toFixed(2), 'done', tiles, 'tiles')
}

const byId = new Map()
for (const name of fs.readdirSync(cacheDir)) {
  if (!name.endsWith('.json')) continue
  const json = JSON.parse(fs.readFileSync(path.join(cacheDir, name), 'utf8'))
  for (const el of json.elements || []) {
    if (el.type === 'way' && el.id) byId.set(el.id, el)
  }
}
const raw = path.join(cacheDir, 'all-ways.json')
fs.writeFileSync(raw, JSON.stringify({ elements: [...byId.values()] }))
console.log('ways', byId.size)
await import('./build-gb-rail-graph.mjs')
