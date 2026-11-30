/**
 * The rail router, built the way OpenRailRouting works. The network is our own rail geometry with the
 * hand edits in. A line joins another only at a point they share, or where one line's end lands on the
 * other (a T-junction). Between those points a train stays on its track: it never steps across to the
 * track beside it, and it cannot turn back on itself. A route is the shortest way along the track
 * between two points.
 *
 * Lines are `[[lng, lat], …]`. A route is `[[lat, lng], …]`.
 */
import { effectiveLinesFor, restrictedKey, trackOverridesStamp } from "./track-overrides.js";
import { importedRailLines } from "./rail-lines.js";

const M_PER_DEG = 111_320;
/** A line's loose end this close to another line is joined to it. */
const SNAP_M = 2;
/** A loose end whose own heading meets another line within this far is joined to it too. */
const REACH_M = 6;
/**
 * The cost of taking a turnout, in metres. At a point where the track divides, the straightest way on is free and any
 * other way costs this much. A train stays on its running line unless the route needs it to change, so it does not cut
 * the inside of a curve by crossing over before it and back after it.
 */
const DIVERGE_PENALTY_M = 300;
/** A way on this much more bent than the straightest is a turnout. */
const DIVERGE_ANGLE = (3 * Math.PI) / 180;
/**
 * A change of track costs more the further it is from where the route ends, by this much for every metre still to
 * go. Of two ways that are otherwise as good, the train changes track as late as it can, not at the first crossover.
 */
const LATE_WEIGHT = 0.02;
/**
 * Trains run on the left. Of the tracks that run side by side, a train on the right-hand half runs on the wrong
 * side, which costs this fraction of its length on top, so it uses the track on its left when a crossover lets it.
 */
const WRONG_SIDE_WEIGHT = 2;
/** Tracks this near and this nearly parallel run side by side. */
const SIDE_BY_SIDE_M = [2, 15];
const SIDE_BY_SIDE_ANGLE = (20 * Math.PI) / 180;
/** The sharpest turn a train can make at a point. */
const MAX_TURN = (100 * Math.PI) / 180;
/** Cells for finding the nearest track, about 45 m. */
const GRID = 0.0004;
/**
 * A point is placed on the nearest track. Another track only counts when it is about as near, so a point
 * that sits exactly between two tracks may use either. A point never moves to the track beside it.
 */
const ALTERNATIVE_M = 3;
/**
 * A pin that is only a station's position, with no platform known, may be on either track of a pair beside it. The
 * track on the train's left is used, so a train does not come into a station on the wrong side.
 */
const FLEXIBLE_M = 8;
/** For the first or last stop of a service, when its own track cannot be reached: the nearest track that can be. */
const RELAXED_M = 15;
const MAX_CHOICES = 6;
/** Each metre a point sits away from the track costs this many metres of route. */
const OFFSET_WEIGHT = 20;
const SEARCH_M = [60, 300, 1500];

const r6 = (n) => Math.round(n * 1e6) / 1e6;
/** One number for a point on the 1e-6 grid. */
const pointKey = (p) => (Math.round(p[0] * 1e6) + 10_000_000) * 100_000_000 + Math.round(p[1] * 1e6);
/** One number for a cell of the grid. */
const cellKey = (x, y) => (x + 100_000) * 1_000_000 + y;

function metres(aLat, aLng, bLat, bLng) {
  const dy = (bLat - aLat) * M_PER_DEG;
  const dx = (bLng - aLng) * M_PER_DEG * Math.cos(((aLat + bLat) / 2) * (Math.PI / 180));
  return Math.hypot(dx, dy);
}

function angleBetween(h1, h2) {
  let d = Math.abs(h2 - h1);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return d;
}

/** Items by grid cell, kept as plain number lists so a million of them cost little to build. */
class CellIndex {
  constructor() {
    this.head = new Map();
    this.a = [];
    this.b = [];
    this.next = [];
  }
  add(key, a, b = 0) {
    const at = this.a.length;
    this.a.push(a);
    this.b.push(b);
    this.next.push(this.head.get(key) ?? -1);
    this.head.set(key, at);
  }
  /** Calls fn(a, b) for each item in a cell. */
  each(key, fn) {
    for (let at = this.head.get(key) ?? -1; at !== -1; at = this.next[at]) fn(this.a[at], this.b[at]);
  }
}

/** Copies of the lines on a 1e-6 grid, with repeated points taken out. */
function cleanLines(lines) {
  const out = [];
  for (const line of lines) {
    const coords = [];
    for (const point of line) {
      const p = [r6(point[0]), r6(point[1])];
      const last = coords[coords.length - 1];
      if (last && last[0] === p[0] && last[1] === p[1]) continue;
      coords.push(p);
    }
    if (coords.length >= 2) out.push(coords);
  }
  return out;
}

/**
 * A branch or crossover often ends a metre or so short of the track it joins. Its end moves onto that
 * track, and the track gets a point there. Ends that already meet another line are left alone.
 */
function joinLooseEnds(lines) {
  const used = new Map();
  for (const line of lines) for (const key of new Set(line.map(pointKey))) used.set(key, (used.get(key) || 0) + 1);
  const cell = (lng, lat) => cellKey(Math.floor(lng / GRID), Math.floor(lat / GRID));
  // Only the cells beside a loose end are indexed.
  const wanted = new Set();
  const looseEnds = [];
  lines.forEach((coords, way) => {
    for (const end of [0, coords.length - 1]) {
      const p = coords[end];
      if (used.get(pointKey(p)) > 1) continue;
      looseEnds.push([way, end]);
      const cx = Math.floor(p[0] / GRID);
      const cy = Math.floor(p[1] / GRID);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) wanted.add(cellKey(cx + dx, cy + dy));
    }
  });
  const grid = new CellIndex();
  lines.forEach((coords, way) => {
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1];
      const b = coords[i];
      const x0 = Math.floor(Math.min(a[0], b[0]) / GRID);
      const x1 = Math.floor(Math.max(a[0], b[0]) / GRID);
      const y0 = Math.floor(Math.min(a[1], b[1]) / GRID);
      const y1 = Math.floor(Math.max(a[1], b[1]) / GRID);
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const key = cellKey(x, y);
          if (wanted.has(key)) grid.add(key, way, i);
        }
      }
    }
  });
  const inserts = new Map();
  for (const [way, end] of looseEnds) {
    const coords = lines[way];
    const p = coords[end];
    const cos = Math.cos((p[1] * Math.PI) / 180);
    const before = coords[end === 0 ? 1 : coords.length - 2];
    let hx = (p[0] - before[0]) * cos * M_PER_DEG;
    let hy = (p[1] - before[1]) * M_PER_DEG;
    const hl = Math.hypot(hx, hy) || 1;
    hx /= hl;
    hy /= hl;
    let best = null;
    const consider = (other, i) => {
      if (other === way) return;
      const a = lines[other][i - 1];
      const b = lines[other][i];
      const sx = (b[0] - a[0]) * cos * M_PER_DEG;
      const sy = (b[1] - a[1]) * M_PER_DEG;
      const len2 = sx * sx + sy * sy;
      if (len2 === 0) return;
      const px = (p[0] - a[0]) * cos * M_PER_DEG;
      const py = (p[1] - a[1]) * M_PER_DEG;
      const nearest = Math.max(0, Math.min(1, (px * sx + py * sy) / len2));
      let t = nearest;
      let d = Math.hypot(px - t * sx, py - t * sy);
      // Following the end's heading meets the other line within REACH_M: p + s*h = a + t*s.
      const cross = hx * sy - hy * sx;
      if (Math.abs(cross) > 1e-9) {
        const along = (px * sy - py * sx) / -cross;
        const tt = (hx * py - hy * px) / cross;
        if (along >= 0 && along <= REACH_M && tt >= 0 && tt <= 1 && along < d + 1e-9) {
          d = along;
          t = tt;
        }
      }
      if (d > REACH_M || (d > SNAP_M && t === nearest)) return;
      if (!best || d < best.d) best = { d, other, i, t, a, b, length: Math.sqrt(len2) };
    };
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) grid.each(cell(p[0] + dx * GRID, p[1] + dy * GRID), consider);
    if (!best) continue;
    let target;
    const near = best.t * best.length;
    if (near <= SNAP_M) target = best.a;
    else if (best.length - near <= SNAP_M) target = best.b;
    else {
      target = [r6(best.a[0] + (best.b[0] - best.a[0]) * best.t), r6(best.a[1] + (best.b[1] - best.a[1]) * best.t)];
      let list = inserts.get(best.other);
      if (!list) inserts.set(best.other, (list = []));
      list.push([best.i, target]);
    }
    coords[end] = target;
  }
  for (const [way, items] of inserts) {
    items.sort((x, y) => y[0] - x[0]);
    for (const [i, point] of items) lines[way].splice(i, 0, point);
  }
}

/**
 * For each directed edge, whether a train running that way is on the right-hand half of the tracks beside it.
 * Counted on the tracks that run alongside, to the left and to the right of the way it faces.
 */
function wrongSideFlags(lngs, lats, from, to, heading, grid, edges) {
  const flags = new Uint8Array(edges * 2);
  for (let e = 0; e < edges; e++) {
    const a = from[e];
    const b = to[e];
    const mx = (lngs[a] + lngs[b]) / 2;
    const my = (lats[a] + lats[b]) / 2;
    const cos = Math.cos((my * Math.PI) / 180);
    const h = heading[2 * e];
    const hx = Math.cos(h);
    const hy = Math.sin(h);
    const cx = Math.floor(mx / GRID);
    const cy = Math.floor(my / GRID);
    const seen = new Set();
    const tracks = new Set();
    let left = 0;
    let right = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        grid.each(cellKey(cx + dx, cy + dy), (f) => {
          if (f === e || seen.has(f)) return;
          seen.add(f);
          const px = (lngs[from[f]] - mx) * cos * M_PER_DEG;
          const py = (lats[from[f]] - my) * M_PER_DEG;
          const sx = (lngs[to[f]] - lngs[from[f]]) * cos * M_PER_DEG;
          const sy = (lats[to[f]] - lats[from[f]]) * M_PER_DEG;
          const len2 = sx * sx + sy * sy;
          if (len2 === 0) return;
          const t = Math.max(0, Math.min(1, -(px * sx + py * sy) / len2));
          const nx = px + t * sx;
          const ny = py + t * sy;
          const d = Math.hypot(nx, ny);
          if (d < SIDE_BY_SIDE_M[0] || d > SIDE_BY_SIDE_M[1]) return;
          let turn = Math.abs(heading[2 * f] - h) % Math.PI;
          if (turn > Math.PI / 2) turn = Math.PI - turn;
          if (turn > SIDE_BY_SIDE_ANGLE) return;
          const side = hx * ny - hy * nx > 0 ? 1 : -1;
          // The same track, found through two of its pieces, is counted once.
          const key = side * (1 + Math.round(d / 1.7));
          if (tracks.has(key)) return;
          tracks.add(key);
          if (side > 0) left++;
          else right++;
        });
      }
    }
    // Facing the other way, left and right swap.
    flags[2 * e] = left + right >= 1 && 2 * left >= left + right + 1 ? 1 : 0;
    flags[2 * e + 1] = left + right >= 1 && 2 * right >= left + right + 1 ? 1 : 0;
  }
  return flags;
}

/** The network a route is found on. */
export function buildNetwork(rawLines) {
  const lines = cleanLines(rawLines);
  joinLooseEnds(lines);

  const nodeIndex = new Map();
  const lngs = [];
  const lats = [];
  const nodeAt = (p) => {
    const key = pointKey(p);
    let id = nodeIndex.get(key);
    if (id === undefined) {
      id = lngs.length;
      nodeIndex.set(key, id);
      lngs.push(p[0]);
      lats.push(p[1]);
    }
    return id;
  };
  const from = [];
  const to = [];
  const seen = new Map();
  // For each piece of track, the piece that carries on along the same line, as pairs of directed edges.
  const carryOn = [];
  for (const line of lines) {
    let prev = nodeAt(line[0]);
    let before = -1;
    for (let i = 1; i < line.length; i++) {
      const id = nodeAt(line[i]);
      if (id === prev) continue;
      const key = prev < id ? prev * 4_194_304 + id : id * 4_194_304 + prev;
      let e = seen.get(key);
      if (e === undefined) {
        e = from.length;
        seen.set(key, e);
        from.push(prev);
        to.push(id);
      }
      // The directed edge this line travels along here.
      const now = from[e] === prev ? 2 * e : 2 * e + 1;
      if (before !== -1) carryOn.push(before, now);
      before = now;
      prev = id;
    }
  }
  const edges = from.length;
  const next = new Int32Array(edges * 2).fill(-1);
  for (let k = 0; k < carryOn.length; k += 2) {
    const a = carryOn[k];
    const b = carryOn[k + 1];
    if (next[a] === -1) next[a] = b;
    // Travelling the line the other way, the piece after b is a.
    if (next[b ^ 1] === -1) next[b ^ 1] = a ^ 1;
  }
  const length = new Float32Array(edges);
  // Directed edge 2e runs from -> to, 2e + 1 runs to -> from.
  const heading = new Float32Array(edges * 2);
  for (let e = 0; e < edges; e++) {
    const a = from[e];
    const b = to[e];
    length[e] = metres(lats[a], lngs[a], lats[b], lngs[b]);
    const dy = (lats[b] - lats[a]) * M_PER_DEG;
    const dx = (lngs[b] - lngs[a]) * M_PER_DEG * Math.cos(((lats[a] + lats[b]) / 2) * (Math.PI / 180));
    heading[2 * e] = Math.atan2(dy, dx);
    heading[2 * e + 1] = Math.atan2(-dy, -dx);
  }
  const nodes = lngs.length;
  const outStart = new Uint32Array(nodes + 1);
  for (let e = 0; e < edges; e++) {
    outStart[from[e] + 1]++;
    outStart[to[e] + 1]++;
  }
  for (let n = 0; n < nodes; n++) outStart[n + 1] += outStart[n];
  const fill = outStart.slice(0, nodes);
  const outEdge = new Int32Array(edges * 2);
  for (let e = 0; e < edges; e++) {
    outEdge[fill[from[e]]++] = 2 * e;
    outEdge[fill[to[e]]++] = 2 * e + 1;
  }

  // Edges by cell, for finding the nearest track.
  const grid = new CellIndex();
  for (let e = 0; e < edges; e++) {
    const x0 = Math.floor(Math.min(lngs[from[e]], lngs[to[e]]) / GRID);
    const x1 = Math.floor(Math.max(lngs[from[e]], lngs[to[e]]) / GRID);
    const y0 = Math.floor(Math.min(lats[from[e]], lats[to[e]]) / GRID);
    const y1 = Math.floor(Math.max(lats[from[e]], lats[to[e]]) / GRID);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) grid.add(cellKey(x, y), e);
  }
  const wrong = wrongSideFlags(lngs, lats, from, to, heading, grid, edges);
  return {
    lngs: Float64Array.from(lngs),
    lats: Float64Array.from(lats),
    from: Int32Array.from(from),
    to: Int32Array.from(to),
    length,
    heading,
    next,
    wrong,
    outStart,
    outEdge,
    grid,
    nodes,
    edges,
    // Scratch space the search reuses, with a stamp so it need not be cleared.
    cost: new Float64Array(edges * 2),
    prev: new Int32Array(edges * 2),
    mark: new Uint32Array(edges * 2),
    run: 0,
  };
}

/** The tracks a point can be placed on: the nearest, and others a little further that the route may prefer. */
function snapPoint(net, lat, lng, alternative = ALTERNATIVE_M) {
  const cos = Math.cos((lat * Math.PI) / 180);
  for (const radius of SEARCH_M) {
    const cells = Math.ceil(radius / (GRID * M_PER_DEG * Math.min(1, cos + 0.0001))) + 0;
    const cx = Math.floor(lng / GRID);
    const cy = Math.floor(lat / GRID);
    const found = new Map();
    for (let x = cx - cells; x <= cx + cells; x++) {
      for (let y = cy - cells; y <= cy + cells; y++) {
        net.grid.each(cellKey(x, y), (e) => {
          if (found.has(e)) return;
          const a = net.from[e];
          const b = net.to[e];
          const ax = net.lngs[a];
          const ay = net.lats[a];
          const dx = (net.lngs[b] - ax) * cos * M_PER_DEG;
          const dy = (net.lats[b] - ay) * M_PER_DEG;
          const px = (lng - ax) * cos * M_PER_DEG;
          const py = (lat - ay) * M_PER_DEG;
          const len2 = dx * dx + dy * dy;
          const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
          found.set(e, { e, t, d: Math.hypot(px - t * dx, py - t * dy) });
        });
      }
    }
    const list = [...found.values()].filter((item) => item.d <= radius).sort((p, q) => p.d - q.d);
    if (!list.length) continue;
    const nearest = list[0].d;
    const choices = list.filter((item) => item.d <= nearest + alternative).slice(0, MAX_CHOICES);
    return choices.map((item) => {
      const a = net.from[item.e];
      const b = net.to[item.e];
      return {
        edge: item.e,
        t: item.t,
        extra: OFFSET_WEIGHT * item.d,
        lat: net.lats[a] + (net.lats[b] - net.lats[a]) * item.t,
        lng: net.lngs[a] + (net.lngs[b] - net.lngs[a]) * item.t,
      };
    });
  }
  return [];
}

class Heap {
  constructor() {
    this.keys = [];
    this.items = [];
  }
  get size() {
    return this.keys.length;
  }
  push(key, item) {
    const keys = this.keys;
    const items = this.items;
    let i = keys.length;
    keys.push(key);
    items.push(item);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      keys[i] = keys[parent];
      items[i] = items[parent];
      i = parent;
    }
    keys[i] = key;
    items[i] = item;
  }
  pop() {
    const keys = this.keys;
    const items = this.items;
    const top = [keys[0], items[0]];
    const key = keys.pop();
    const item = items.pop();
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= n) break;
        if (child + 1 < n && keys[child + 1] < keys[child]) child++;
        if (keys[child] >= key) break;
        keys[i] = keys[child];
        items[i] = items[child];
        i = child;
      }
      keys[i] = key;
      items[i] = item;
    }
    return top;
  }
}

/** The shortest way along the track between two points, as `[lat, lng]` points, or null. */
export function routeOnNetwork(net, from, to, options = {}) {
  if (!net || net.edges === 0) return null;
  const alternative = (flexible) => (options.relaxed ? RELAXED_M : flexible ? FLEXIBLE_M : ALTERNATIVE_M);
  const starts = snapPoint(net, from[0], from[1], alternative(options.flexFrom === true));
  const ends = snapPoint(net, to[0], to[1], alternative(options.flexTo === true));
  if (!starts.length || !ends.length) return null;

  // Where a route may leave a point to reach the end: node -> the directed edges that run on to an end point.
  const goalAt = new Map();
  for (const end of ends) {
    for (const dir of [0, 1]) {
      const state = 2 * end.edge + dir;
      const node = dir === 0 ? net.from[end.edge] : net.to[end.edge];
      const partial = (dir === 0 ? end.t : 1 - end.t) * net.length[end.edge];
      let list = goalAt.get(node);
      if (!list) goalAt.set(node, (list = []));
      list.push({ state, partial: partial + end.extra, end });
    }
  }

  net.run++;
  const run = net.run;
  const heap = new Heap();
  const startOf = new Map();
  let best = Infinity;
  let bestState = -1;
  let bestEnd = null;
  let bestStart = null;
  let direct = null;
  const aimLat = to[0];
  const aimLng = to[1];
  const guess = (node) => Math.max(0, metres(net.lats[node], net.lngs[node], aimLat, aimLng) - 80) * 0.9;

  for (const start of starts) {
    for (const end of ends) {
      if (end.edge === start.edge) {
        // Along the one piece of track: only the way the train is already heading.
        const dir = end.t >= start.t ? 0 : 1;
        if (options.heading != null && end.t !== start.t && angleBetween(options.heading, net.heading[2 * start.edge + dir]) > MAX_TURN) continue;
        const cost = Math.abs(end.t - start.t) * net.length[start.edge] + start.extra + end.extra;
        if (cost < best) {
          best = cost;
          direct = { start, end };
          bestState = -2;
        }
      }
    }
    for (const dir of [0, 1]) {
      const state = 2 * start.edge + dir;
      // A leg carries on the way the last one was heading, so a route never turns back at a waypoint.
      if (options.heading != null && angleBetween(options.heading, net.heading[state]) > MAX_TURN) continue;
      const remaining = (dir === 0 ? 1 - start.t : start.t) * net.length[start.edge];
      const cost = remaining + start.extra;
      if (net.mark[state] === run && net.cost[state] <= cost) continue;
      net.mark[state] = run;
      net.cost[state] = cost;
      net.prev[state] = -1;
      startOf.set(state, start);
      const node = dir === 0 ? net.to[start.edge] : net.from[start.edge];
      heap.push(cost + guess(node), state);
    }
  }

  while (heap.size) {
    const [f, state] = heap.pop();
    if (f >= best) break;
    const g = net.cost[state];
    const edge = state >> 1;
    const node = state & 1 ? net.from[edge] : net.to[edge];
    const arriving = net.heading[state];
    if (f - guess(node) > g + 1e-6) continue;
    for (const goal of goalAt.get(node) || []) {
      if (goal.state === (state ^ 1)) continue;
      if (angleBetween(arriving, net.heading[goal.state]) > MAX_TURN) continue;
      const cost = g + goal.partial;
      if (cost < best) {
        best = cost;
        bestState = state;
        bestEnd = goal;
        bestStart = null;
        direct = null;
      }
    }
    // Carrying on along the line the train is on is free. Where that line ends, the straightest way on is.
    // Anything else is a turnout, which costs DIVERGE_PENALTY_M.
    const carries = net.next[state];
    let straightest = Infinity;
    if (carries === -1) {
      for (let k = net.outStart[node]; k < net.outStart[node + 1]; k++) {
        const out = net.outEdge[k];
        if (out === (state ^ 1)) continue;
        const bend = angleBetween(arriving, net.heading[out]);
        if (bend <= MAX_TURN && bend < straightest) straightest = bend;
      }
    }
    for (let k = net.outStart[node]; k < net.outStart[node + 1]; k++) {
      const out = net.outEdge[k];
      if (out === (state ^ 1)) continue;
      const bend = angleBetween(arriving, net.heading[out]);
      if (bend > MAX_TURN) continue;
      const free = carries === -1 ? bend - straightest <= DIVERGE_ANGLE : out === carries;
      let cost = g + net.length[out >> 1] * (net.wrong[out] ? 1 + WRONG_SIDE_WEIGHT : 1);
      if (!free) cost += DIVERGE_PENALTY_M + LATE_WEIGHT * metres(net.lats[node], net.lngs[node], aimLat, aimLng);
      if (net.mark[out] === run && net.cost[out] <= cost) continue;
      net.mark[out] = run;
      net.cost[out] = cost;
      net.prev[out] = state;
      const ahead = out & 1 ? net.from[out >> 1] : net.to[out >> 1];
      heap.push(cost + guess(ahead), out);
    }
  }
  if (!Number.isFinite(best)) return null;

  if (direct) return [[direct.start.lat, direct.start.lng], [direct.end.lat, direct.end.lng]];
  const states = [];
  for (let s = bestState; s !== -1; s = net.prev[s]) states.push(s);
  states.reverse();
  const first = startOf.get(states[0]);
  const path = [[first.lat, first.lng]];
  for (const s of states) {
    const e = s >> 1;
    const node = s & 1 ? net.from[e] : net.to[e];
    path.push([net.lats[node], net.lngs[node]]);
  }
  path.push([bestEnd.end.lat, bestEnd.end.lng]);
  return path;
}

/** The way a path is heading at its end, in the same terms as the network's own headings. */
export function endHeading(path) {
  for (let i = path.length - 1; i > 0; i--) {
    const a = path[i - 1];
    const b = path[i];
    const dy = (b[0] - a[0]) * M_PER_DEG;
    const dx = (b[1] - a[1]) * M_PER_DEG * Math.cos(((a[0] + b[0]) / 2) * (Math.PI / 180));
    if (Math.hypot(dx, dy) > 0.2) return Math.atan2(dy, dx);
  }
  return null;
}

function pathMetres(path) {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += metres(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1]);
  return total;
}

/** Where the segments p-q and a-b cross, as `[lat, lng]`, or null. Points are `[lat, lng]`. */
function crossPoint(p, q, a, b) {
  const d = (q[1] - p[1]) * (b[0] - a[0]) - (q[0] - p[0]) * (b[1] - a[1]);
  if (Math.abs(d) < 1e-15) return null;
  const t = ((a[1] - p[1]) * (b[0] - a[0]) - (a[0] - p[0]) * (b[1] - a[1])) / d;
  const u = ((a[1] - p[1]) * (q[0] - p[0]) - (a[0] - p[0]) * (q[1] - p[1])) / d;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
}

/** Every place a track crosses a gate, the line drawn across the tracks at a junction. A point is `[lat, lng]`. */
export function gateCrossings(net, gate) {
  const found = [];
  const seen = new Set();
  for (let g = 1; g < gate.length; g++) {
    const a = gate[g - 1];
    const b = gate[g];
    const x0 = Math.floor((Math.min(a[1], b[1]) - GRID * 0.01) / GRID);
    const x1 = Math.floor((Math.max(a[1], b[1]) + GRID * 0.01) / GRID);
    const y0 = Math.floor((Math.min(a[0], b[0]) - GRID * 0.01) / GRID);
    const y1 = Math.floor((Math.max(a[0], b[0]) + GRID * 0.01) / GRID);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        net.grid.each(cellKey(x, y), (e) => {
          if (seen.has(e * 8 + g)) return;
          seen.add(e * 8 + g);
          const from = net.from[e];
          const to = net.to[e];
          const at = crossPoint([net.lats[from], net.lngs[from]], [net.lats[to], net.lngs[to]], a, b);
          if (at) found.push({ edge: e, point: at });
        });
      }
    }
  }
  return found;
}

const networks = new Map();
const building = new Map();
let builtStamp = -1;

/** The network for the hand edits that apply to a service calling or passing these TIPLOCs. */
async function networkFor(tiplocs) {
  const stamp = trackOverridesStamp();
  if (stamp !== builtStamp) {
    networks.clear();
    builtStamp = stamp;
  }
  const key = restrictedKey(tiplocs);
  const hit = networks.get(key);
  if (hit) return hit;
  let job = building.get(`${stamp}|${key}`);
  if (!job) {
    job = new Promise((resolve) => setTimeout(resolve, 0))
      .then(() => {
        const started = Date.now();
        const lines = effectiveLinesFor(importedRailLines(), tiplocs);
        const net = buildNetwork(lines);
        console.log(`rail router network ${key || "base"}: ${lines.length} lines, ${net.nodes} points, ${Date.now() - started}ms`);
        if (stamp === builtStamp) {
          if (networks.size >= 4) networks.delete(networks.keys().next().value);
          networks.set(key, net);
        }
        return net;
      })
      .finally(() => building.delete(`${stamp}|${key}`));
    building.set(`${stamp}|${key}`, job);
  }
  return job;
}

/**
 * One leg on our own rail, as `[lat, lng]` points, or null when there is no way along the track.
 * `options.tiplocs`: the TIPLOCs the service calls at or passes, which decide which limited hand edits apply.
 * `options.heading`: the way the train is heading where the leg starts, so it does not turn back.
 * A target with a gate, `[lat, lng, { gate }]`, is reached by crossing the gate on any track that crosses it. The
 * crossing is chosen with `options.after`, the point that follows, so the way on is possible too.
 */
export async function routeLegOnGraph(from, to, options = {}) {
  const net = await networkFor(options.tiplocs);
  const route = {
    relaxed: options.relaxed === true,
    heading: options.heading ?? null,
    flexFrom: options.flexFrom === true,
    flexTo: Boolean(to[2] && to[2].flex),
  };
  const gate = to[2] && to[2].gate;
  if (!gate) {
    const path = routeOnNetwork(net, from, to, route);
    return path && path.length >= 2 ? path : null;
  }
  let best = null;
  for (const crossing of gateCrossings(net, gate)) {
    const first = routeOnNetwork(net, from, crossing.point, route);
    if (!first || first.length < 2) continue;
    let total = pathMetres(first);
    if (options.after) {
      const onward = shortestTo(net, first[first.length - 1], options.after, { relaxed: route.relaxed, heading: endHeading(first) });
      if (!onward) continue;
      total += onward;
    }
    if (!best || total < best.total) best = { total, path: first };
  }
  return best ? best.path : null;
}

/** How far it is along the track from a point to a target, which may be a gate crossed on any track. Null when there is no way. */
function shortestTo(net, from, target, options) {
  const flexTo = Boolean(target[2] && target[2].flex);
  const gate = target[2] && target[2].gate;
  if (!gate) {
    const path = routeOnNetwork(net, from, target, { ...options, flexTo });
    return path ? pathMetres(path) : null;
  }
  let best = null;
  for (const crossing of gateCrossings(net, gate)) {
    const path = routeOnNetwork(net, from, crossing.point, options);
    if (path && (best === null || pathMetres(path) < best)) best = pathMetres(path);
  }
  return best;
}

/** Builds the base network if it is not built yet. Called at start-up, so the first service map does not wait for it. */
export function warmRailRouter() {
  return networkFor(undefined).then(() => true, () => false);
}

/** Bumped when routes are drawn differently, so a kept copy is asked for again. */
export const RAIL_ROUTER_REVISION = 1;

setTimeout(() => void warmRailRouter(), 3000).unref();

const OWN_LEG_SLACK = 1.8;
/** A whole line may be this much longer than the chain of its stops. */
const ROUTE_SLACK = 1.5;

/** The most a leg may run on our rails. A long leg may go round by the junction the timetable names, so it gets more room. */
function legAllowance(direct) {
  return direct < 1000 ? direct * OWN_LEG_SLACK + 300 : direct * 2.4 + 1000;
}

function between(a, b) {
  return metres(a[0], a[1], b[0], b[1]);
}

function joinLegs(legs) {
  const out = [];
  for (const leg of legs) {
    if (!out.length) out.push(...leg);
    else out.push(...leg.slice(1));
  }
  return out;
}

/**
 * The line through every point on our own rail, changing track only where lines join. Points are
 * `[lat, lng]`, and a point may carry a gate as a third item, `[lat, lng, { gate }]`: that point is reached
 * by crossing the gate on any track that crosses it. Each leg starts where the last one ended and heads on
 * the way it was going, so the line never turns back at a waypoint. A waypoint in the middle that the
 * rails cannot reach is left out, so the line still follows our track. The first and last points must be
 * reached: if their own track cannot be, the nearest track that can is used. Null when they cannot.
 */
export async function ownRailRoute(points, onLeg = routeLegOnGraph, options = {}) {
  let list = points;
  // A stop on a dead end can be reached but nothing can be reached from it. When the line then cannot go on, the
  // stop it got stuck at is left out and the line is drawn again without it.
  let dropped = 0;
  for (let tries = 0; tries < 6; tries++) {
    const done = await drawLegs(list, onLeg, options);
    if (done.path) return sensibleRoute(done.path, points, done.skipped + dropped);
    if (done.stuckAt === null || done.stuckAt <= 0 || done.stuckAt >= list.length - 1) return null;
    console.log(`own rail route: point ${done.stuckAt} (${list[done.stuckAt].slice(0, 2).join(",")}) leads nowhere, left out`);
    dropped++;
    list = list.filter((_, i) => i !== done.stuckAt);
  }
  return null;
}

/**
 * A line is only used when it still looks like the journey: not far longer than the stops in a chain, and with few of
 * them left out. Otherwise our track has a break the line went round, and it is better drawn some other way than wrongly.
 */
function sensibleRoute(path, points, leftOut) {
  let chain = 0;
  for (let i = 1; i < points.length; i++) chain += between(points[i - 1], points[i]);
  let drawn = 0;
  for (let i = 1; i < path.length; i++) drawn += between(path[i - 1], path[i]);
  if (drawn > chain * ROUTE_SLACK + 2000) {
    console.log(`own rail route: refused, ${Math.round(drawn)} m for stops ${Math.round(chain)} m apart`);
    return null;
  }
  if (leftOut > Math.max(2, Math.floor(points.length * 0.15))) {
    console.log(`own rail route: refused, ${leftOut} of ${points.length} points left out`);
    return null;
  }
  return path;
}

async function drawLegs(points, onLeg, options) {
  const legs = [];
  let skipped = 0;
  let start = points[0];
  let heading = null;
  let from = 0;
  for (let i = 1; i < points.length; i++) {
    const after = i + 1 < points.length ? points[i + 1] : null;
    const attempt = async (relaxed) => {
      const leg = await onLeg(start, points[i], { ...options, relaxed, heading, after, flexFrom: legs.length === 0 && Boolean(points[0][2] && points[0][2].flex) });
      let along = 0;
      if (leg) for (let k = 1; k < leg.length; k++) along += between(leg[k - 1], leg[k]);
      const direct = between(start, points[i]);
      // A route far longer than the way between its ends has gone round, not along.
      return { leg, along, direct, sensible: !!leg && leg.length >= 2 && along <= legAllowance(direct) };
    };
    let result = await attempt(false);
    const isEnd = from === 0 || i === points.length - 1;
    if (!result.sensible && isEnd) {
      const relaxed = await attempt(true);
      if (relaxed.sensible) result = relaxed;
    }
    const { leg, along, direct, sensible } = result;
    if (sensible) {
      legs.push(leg);
      start = leg[leg.length - 1];
      heading = endHeading(leg);
      from = i;
      continue;
    }
    const why = leg ? `${Math.round(along)} m against ${Math.round(direct)} m direct` : "no leg";
    if (i < points.length - 1) {
      console.log(`own rail route: point ${i} (${points[i].slice(0, 2).join(",")}) left out, ${why}`);
      skipped++;
      continue;
    }
    console.log(`own rail route: last leg ${i} missed, ${why}`);
    return { path: null, stuckAt: from };
  }
  return { path: legs.length ? joinLegs(legs) : null, stuckAt: null, skipped };
}
