/**
 * Turn the Overpass `out geom` download of GB running lines into the compact
 * line file the service map routes on. Run by fetch-gb-rail-graph.mjs, or by hand:
 *
 *   node scripts/build-gb-rail-graph.mjs [.cache/overpass-rail/all-ways.json]
 *
 * Every way keeps its own ends, so the joins between ways stay exact. Points
 * on a straight run are dropped, so a curve keeps its shape within a metre.
 */
import fs from 'node:fs'

const given = process.argv[2] || '.cache/overpass-rail'
const source = fs.statSync(given).isDirectory() ? `${given}/all-ways.json` : given
const target = 'public/data/gb-passenger-rail.json'
/** Straight to within this many metres. */
const TOLERANCE_M = 0.8

const M_PER_DEG = 111320

/** Metres from the line through a and b, in a flat local frame. */
function offLine(p, a, b, cos) {
  const ax = a[0] * cos * M_PER_DEG
  const ay = a[1] * M_PER_DEG
  const bx = b[0] * cos * M_PER_DEG
  const by = b[1] * M_PER_DEG
  const px = p[0] * cos * M_PER_DEG
  const py = p[1] * M_PER_DEG
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  if (len2 === 0) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

const keyOf = (pair) => `${pair[0]},${pair[1]}`

/**
 * Douglas-Peucker, without recursion. The two ends always stay, and so does any
 * point another way also passes through: that is a junction or a crossover, and
 * both tracks must still meet there.
 */
function simplify(coords, shared) {
  if (coords.length < 3) return coords
  const cos = Math.cos((coords[0][1] * Math.PI) / 180)
  const keep = new Uint8Array(coords.length)
  keep[0] = 1
  keep[coords.length - 1] = 1
  const stack = []
  let start = 0
  for (let i = 1; i < coords.length; i++) {
    if (i === coords.length - 1 || shared.has(keyOf(coords[i]))) {
      keep[i] = 1
      if (i - start > 1) stack.push([start, i])
      start = i
    }
  }
  while (stack.length) {
    const [from, to] = stack.pop()
    let worst = -1
    let at = -1
    for (let i = from + 1; i < to; i++) {
      const d = offLine(coords[i], coords[from], coords[to], cos)
      if (d > worst) {
        worst = d
        at = i
      }
    }
    if (at > 0 && worst > TOLERANCE_M) {
      keep[at] = 1
      stack.push([from, at], [at, to])
    }
  }
  return coords.filter((_, i) => keep[i])
}

const raw = JSON.parse(fs.readFileSync(source, 'utf8'))
const ways = []
const seen = new Map()
for (const el of raw.elements || []) {
  if (!el.geometry || el.geometry.length < 2) continue
  const coords = []
  for (const point of el.geometry) {
    if (!Number.isFinite(point.lon) || !Number.isFinite(point.lat)) continue
    const pair = [Math.round(point.lon * 1e6) / 1e6, Math.round(point.lat * 1e6) / 1e6]
    const last = coords[coords.length - 1]
    if (last && last[0] === pair[0] && last[1] === pair[1]) continue
    coords.push(pair)
  }
  if (coords.length < 2) continue
  ways.push(coords)
  for (const key of new Set(coords.map(keyOf))) seen.set(key, (seen.get(key) || 0) + 1)
}
/**
 * OpenStreetMap cuts a track into many short ways. Where exactly two ways meet end to end, nothing
 * branches, so they are one line. Long lines survive a zoomed-out map, short ones are dropped by it.
 */
function chain(list) {
  const ends = new Map()
  list.forEach((coords, index) => {
    for (const end of [0, 1]) {
      const key = keyOf(coords[end ? coords.length - 1 : 0])
      if (!ends.has(key)) ends.set(key, [])
      ends.get(key).push([index, end])
    }
  })
  const through = (key, index) => {
    // Only two ways meet here, both by an end, and no other way passes through.
    if (seen.get(key) !== 2) return null
    const here = ends.get(key) || []
    const other = here.filter(([i]) => i !== index)
    return here.length === 2 && other.length === 1 ? other[0] : null
  }
  const used = new Uint8Array(list.length)
  const merged = []
  for (let start = 0; start < list.length; start++) {
    if (used[start]) continue
    used[start] = 1
    let line = list[start].slice()
    for (let side = 0; side < 2; side++) {
      for (;;) {
        const tip = line[line.length - 1]
        const next = through(keyOf(tip), -1)
        const hit = (ends.get(keyOf(tip)) || []).find(([i]) => !used[i])
        if (!next && !hit) break
        const found = (ends.get(keyOf(tip)) || []).filter(([i]) => !used[i])
        if (seen.get(keyOf(tip)) !== 2 || found.length !== 1) break
        const [index, end] = found[0]
        used[index] = 1
        const piece = end === 0 ? list[index] : list[index].slice().reverse()
        line = line.concat(piece.slice(1))
      }
      line.reverse()
    }
    merged.push(line)
  }
  return merged
}

// A point on more than one way is where they meet.
const shared = new Set()
for (const [key, count] of seen) if (count > 1) shared.add(key)

const joined = chain(ways)
console.log(`${ways.length} ways joined into ${joined.length} lines`)
const lines = []
let before = 0
for (const coords of joined) {
  before += coords.length
  const kept = simplify(coords, shared)
  if (kept.length >= 2) lines.push(kept)
}
console.log(`${shared.size} junction points kept`)

fs.writeFileSync(target, JSON.stringify({ lines }))
const points = lines.reduce((sum, line) => sum + line.length, 0)
const bytes = fs.statSync(target).size
console.log(`${lines.length} lines, ${before} -> ${points} points, ${(bytes / 1e6).toFixed(1)} MB -> ${target}`)
