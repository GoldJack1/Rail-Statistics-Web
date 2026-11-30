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
const SNAP_M = 1.5
/** How far a way's own heading is followed to find the track it was meant to join. */
const REACH_M = 6
const GRID = 0.0002

/**
 * A branch or crossover often ends a metre short of the track it joins, with no point in common.
 * Where a way's end is within SNAP_M of another way, the end moves onto it and that way gets a point
 * there, so the two meet exactly. Ends that already meet another way are left alone.
 */
function snapEnds(list, shared) {
  const cell = (lng, lat) => `${Math.floor(lng / GRID)}:${Math.floor(lat / GRID)}`
  const grid = new Map()
  list.forEach((coords, way) => {
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1]
      const b = coords[i]
      const x0 = Math.floor(Math.min(a[0], b[0]) / GRID)
      const x1 = Math.floor(Math.max(a[0], b[0]) / GRID)
      const y0 = Math.floor(Math.min(a[1], b[1]) / GRID)
      const y1 = Math.floor(Math.max(a[1], b[1]) / GRID)
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const key = `${x}:${y}`
          if (!grid.has(key)) grid.set(key, [])
          grid.get(key).push([way, i])
        }
      }
    }
  })
  const inserts = new Map()
  let moved = 0
  list.forEach((coords, way) => {
    for (const end of [0, coords.length - 1]) {
      const p = coords[end]
      if (shared.has(keyOf(p))) continue
      const cos = Math.cos((p[1] * Math.PI) / 180)
      let best = null
      // The way's own heading, from its last-but-one point to the end, in metres.
      const before = coords[end === 0 ? 1 : coords.length - 2]
      let hx = (p[0] - before[0]) * cos * M_PER_DEG
      let hy = (p[1] - before[1]) * M_PER_DEG
      const hl = Math.hypot(hx, hy) || 1
      hx /= hl
      hy /= hl
      const cells = new Set()
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) cells.add(cell(p[0] + dx * GRID, p[1] + dy * GRID))
      for (const key of cells) {
        for (const [other, i] of grid.get(key) || []) {
          if (other === way) continue
          const a = list[other][i - 1]
          const b = list[other][i]
          const dx = (b[0] - a[0]) * cos * M_PER_DEG
          const dy = (b[1] - a[1]) * M_PER_DEG
          const len2 = dx * dx + dy * dy
          if (len2 === 0) continue
          const px = (p[0] - a[0]) * cos * M_PER_DEG
          const py = (p[1] - a[1]) * M_PER_DEG
          const t = Math.max(0, Math.min(1, (px * dx + py * dy) / len2))
          let d = Math.hypot(px - t * dx, py - t * dy)
          let at = t
          // Following the heading ahead meets the other track within REACH_M: solve p + s*h = a + t*d.
          const cross = hx * dy - hy * dx
          if (Math.abs(cross) > 1e-9) {
            const along = (px * dy - py * dx) / -cross
            const tt = (hx * py - hy * px) / cross
            if (along >= 0 && along <= REACH_M && tt >= 0 && tt <= 1 && along < d + 1e-9) {
              d = along
              at = tt
            }
          }
          if (d > Math.max(SNAP_M, REACH_M) || (d > SNAP_M && at === t)) continue
          if (!best || d < best.d) best = { d, other, i, t: at, a, b }
        }
      }
      if (!best) continue
      // Meet the nearer end of that piece when it is close, else put a new point on it.
      const near = best.t * Math.hypot((best.b[0] - best.a[0]) * cos * M_PER_DEG, (best.b[1] - best.a[1]) * M_PER_DEG)
      const total = Math.hypot((best.b[0] - best.a[0]) * cos * M_PER_DEG, (best.b[1] - best.a[1]) * M_PER_DEG)
      let target
      if (near <= SNAP_M) target = best.a
      else if (total - near <= SNAP_M) target = best.b
      else {
        target = [Math.round((best.a[0] + (best.b[0] - best.a[0]) * best.t) * 1e6) / 1e6, Math.round((best.a[1] + (best.b[1] - best.a[1]) * best.t) * 1e6) / 1e6]
        if (!inserts.has(best.other)) inserts.set(best.other, [])
        inserts.get(best.other).push([best.i, target])
      }
      coords[end] = target
      moved++
    }
  })
  for (const [way, items] of inserts) {
    const coords = list[way]
    items.sort((x, y) => y[0] - x[0] || 0)
    for (const [i, point] of items) coords.splice(i, 0, point)
  }
  return moved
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

// Passenger links that OpenStreetMap's own tags miss, kept by hand: the Dryclough chord at Halifax, the lines at Knottingley.
const extraPath = 'public/data/gb-rail-extra-lines.json'
if (fs.existsSync(extraPath)) {
  const extra = JSON.parse(fs.readFileSync(extraPath, 'utf8'))
  let added = 0
  for (const line of extra.lines || []) {
    if (!Array.isArray(line) || line.length < 2) continue
    const coords = line.map((p) => [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6])
    ways.push(coords)
    for (const key of new Set(coords.map(keyOf))) seen.set(key, (seen.get(key) || 0) + 1)
    added++
  }
  console.log(`${added} hand-kept extra lines added`)
}

// A point on more than one way is where they meet.
let shared = new Set()
for (const [key, count] of seen) if (count > 1) shared.add(key)
const snapped = snapEnds(ways, shared)
console.log(`${snapped} loose ends moved onto the track beside them`)
seen.clear()
for (const coords of ways) for (const key of new Set(coords.map(keyOf))) seen.set(key, (seen.get(key) || 0) + 1)
shared = new Set()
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
