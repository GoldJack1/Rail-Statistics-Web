/**
 * Download the Sheffield Supertram from OpenStreetMap as our own geometry, a line file like the rail one.
 *
 *   node scripts/fetch-supertram-lines.mjs
 */
import fs from 'node:fs'

const query = `[out:json][timeout:90];
way["railway"~"^(tram|light_rail)$"](53.305,-1.68,53.525,-1.28);
out geom;`
const res = await fetch('https://overpass.openstreetmap.fr/api/interpreter', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'RailStatisticsWebsite/1.0 (+https://railstatistics.co.uk)' },
  body: 'data=' + encodeURIComponent(query),
  signal: AbortSignal.timeout(120000),
})
if (!res.ok) throw new Error(`Overpass ${res.status}`)
const json = await res.json()
const lines = []
for (const el of json.elements || []) {
  if (!el.geometry || el.geometry.length < 2) continue
  const coords = el.geometry.map((p) => [Math.round(p.lon * 1e6) / 1e6, Math.round(p.lat * 1e6) / 1e6])
  lines.push(coords)
}
fs.writeFileSync('public/data/gb-supertram-lines.json', JSON.stringify({ lines }))
console.log(lines.length, 'tram lines')
