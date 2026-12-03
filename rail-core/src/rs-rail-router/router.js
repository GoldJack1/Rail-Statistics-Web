/**
 * RSRailRouter: the Rail Statistics rail router. The quickest way along the OpenStreetMap rail graph
 * through some stops.
 *
 * The search runs over directed edges, because what a train may do at a junction depends on the way it
 * arrived. It is A*: the cost so far plus a straight-line estimate of what is left.
 *
 * - A turn on to another track costs a little. A turn sharper than MAX_TURN_DEGREES is not possible, so a
 *   train never reverses on the line and never takes a branch back the way it came.
 * - A stop is placed on track near it. A *soft* stop may use any track that is nearly as near, and the
 *   cheapest is used. An *exact* stop is placed on the nearest track and is passed straight through, in
 *   the direction the train was already going.
 * - A train may reverse at a stop, at a cost, when the stop says so. A soft stop does by default. An exact stop does not
 *   by default and is passed straight through, but a station or platform is a place where a train stops and may turn
 *   back, so a request can allow it there too.
 */
import { edgeCostsFor } from "./profile.js";
import { segmentMetres } from "./graph.js";
import { ELECTRIFIED_NAMES, FLAG, KIND_NAMES } from "./way-attributes.js";

export const MIN_WAYPOINTS = 2;
export const MAX_WAYPOINTS = 30;

/** A stop is looked for this far out, then further if no track is there. */
const SNAP_RADII_M = [60, 300, 1500];
/** With a filter closing track, a stop is not moved further than this to find track that fits. */
const FILTERED_SNAP_RADII_M = [60, 300];
/** A soft stop may use a track this much further than the nearest one, if that makes the route better. */
const SOFT_ALTERNATIVE_M = 12;
const MAX_CHOICES = 6;
/**
 * A soft stop may also use a different track this far out, one for each way, when the nearest cannot reach the next
 * stop sensibly. A station pinned on the Elizabeth line at Farringdon is 60 m from the Thameslink track it is on.
 * Those cost twice as much for each metre, so they are used only when they save a real distance.
 */
const WIDER_ALTERNATIVE_M = 150;
const WIDER_CHOICES = 16;
const WIDER_OFFSET_FACTOR = 2;
/** Each metre a stop sits from its track costs this many seconds. */
const OFFSET_SECONDS_PER_M = 1;
/** Reversing at a soft stop. */
const REVERSE_SECONDS = 600;
/** Taking a turnout, and the extra cost for each degree it turns. */
const TURNOUT_SECONDS = 8;
const TURN_SECONDS_PER_DEGREE = 0.4;
const STRAIGHT_COS = Math.cos((3 * Math.PI) / 180);
export const MAX_TURN_DEGREES = 110;
const MAX_TURN_COS = Math.cos((MAX_TURN_DEGREES * Math.PI) / 180);
/** A search that has looked at this many directed edges has lost its way. */
const MAX_EXPANSIONS = 3_000_000;
/** A leg with several places it may end looks this much further than its best, so the next leg can choose among them. */
const ALTERNATIVE_SECONDS = 300;

/** Seconds to turn from arriving on `de` to leaving on `de2`, or -1 when no train can. */
function turnSeconds(graph, de, de2) {
  const cos = graph.turnCosine(de, de2);
  if (cos >= STRAIGHT_COS) return 0;
  if (cos < MAX_TURN_COS) return -1;
  return TURNOUT_SECONDS + ((Math.acos(cos) * 180) / Math.PI) * TURN_SECONDS_PER_DEGREE;
}

/** A binary min-heap of numbers keyed by a number. */
class Heap {
  constructor() {
    this.keys = [];
    this.values = [];
  }
  get size() {
    return this.keys.length;
  }
  push(key, value) {
    const keys = this.keys;
    const values = this.values;
    let i = keys.length;
    keys.push(key);
    values.push(value);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      keys[i] = keys[parent];
      values[i] = values[parent];
      i = parent;
    }
    keys[i] = key;
    values[i] = value;
  }
  /** Removes the smallest and returns its value. Its key is left in `lastKey`. */
  pop() {
    const keys = this.keys;
    const values = this.values;
    const top = values[0];
    this.lastKey = keys[0];
    const key = keys.pop();
    const value = values.pop();
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= n) break;
        if (child + 1 < n && keys[child + 1] < keys[child]) child++;
        if (keys[child] >= key) break;
        keys[i] = keys[child];
        values[i] = values[child];
        i = child;
      }
      keys[i] = key;
      values[i] = value;
    }
    return top;
  }
}

/**
 * Track near a place that a stop may be put on, nearest first. A soft stop gets the nearest and any track
 * that is nearly as near. An exact stop gets the nearest only.
 */
function snap(graph, costs, point, mode) {
  const allowed = (edge) => costs.allowed[edge] === 1;
  for (const radius of costs.narrowing ? FILTERED_SNAP_RADII_M : SNAP_RADII_M) {
    const found = graph.nearest(point[0], point[1], radius, allowed, mode === "hard" ? 1 : MAX_CHOICES * 2);
    if (!found.length) continue;
    const nearest = found[0].distM;
    const kept = mode === "hard" ? found : found.filter((c) => c.distM <= nearest + SOFT_ALTERNATIVE_M).slice(0, MAX_CHOICES);
    const choices = kept.map((c) => ({ ...c, offSeconds: c.distM * OFFSET_SECONDS_PER_M }));
    if (mode !== "hard") {
      const ways = new Set(kept.map((c) => graph.way[c.edge]));
      let added = 0;
      for (const c of graph.nearest(point[0], point[1], nearest + WIDER_ALTERNATIVE_M, allowed, 200)) {
        if (added >= WIDER_CHOICES) break;
        if (c.distM <= nearest + SOFT_ALTERNATIVE_M || ways.has(graph.way[c.edge])) continue;
        ways.add(graph.way[c.edge]);
        choices.push({ ...c, offSeconds: c.distM * OFFSET_SECONDS_PER_M * WIDER_OFFSET_FACTOR });
        added++;
      }
    }
    return choices;
  }
  return [];
}

/**
 * The cheapest way from any source to any target. A source is a place on an edge and the directions a train
 * may leave it in; a target is a place on an edge. Returns the pieces of the route (an edge and the two
 * positions along it), or null when there is no way.
 */
function routeLeg(graph, costs, sources, targets) {
  const { weightPerM, minWeightPerM } = costs;
  const generation = ++graph.generation;
  const heap = new Heap();
  // The cheapest way to each target. A leg with several targets keeps looking a little past the first it finds, so the
  // next leg can start from whichever of them suits it.
  const byTarget = new Array(targets.length).fill(null);
  let bestTotal = Infinity;
  const slack = targets.length > 1 ? ALTERNATIVE_SECONDS : 0;
  const offer = (ti, candidate) => {
    if (byTarget[ti] && byTarget[ti].total <= candidate.total) return;
    byTarget[ti] = candidate;
    if (candidate.total < bestTotal) bestTotal = candidate.total;
  };

  const estimate = (node) => {
    let nearest = Infinity;
    for (const t of targets) {
      const m = segmentMetres(graph.jLat[node], graph.jLng[node], t.lat, t.lng);
      if (m < nearest) nearest = m;
    }
    return nearest * minWeightPerM;
  };

  const relax = (de, cost, prev, source) => {
    if (graph.stamp[de] === generation && cost >= graph.dist[de]) return;
    graph.stamp[de] = generation;
    graph.dist[de] = cost;
    graph.prev[de] = prev;
    graph.startSource[de] = source;
    heap.push(cost + estimate(graph.endNode(de)), de);
  };

  sources.forEach((source, si) => {
    const edge = source.edge;
    const length = graph.length[edge];
    for (const { d, penalty } of source.dirs) {
      const base = source.offSeconds + penalty;
      // A target further along the same edge needs no junction at all.
      targets.forEach((target, ti) => {
        if (target.edge !== edge) return;
        const delta = target.along - source.along;
        if (delta !== 0 && (delta > 0 ? 0 : 1) !== d) return;
        const total = base + Math.abs(delta) * weightPerM[edge * 2 + d] + target.offSeconds;
        offer(ti, { total, kind: "direct", source: si, dir: d });
      });
      const remaining = d === 0 ? length - source.along : source.along;
      relax(edge * 2 + d, base + remaining * weightPerM[edge * 2 + d], -1, si);
    }
  });

  let expansions = 0;
  while (heap.size) {
    const de = heap.pop();
    const g = graph.dist[de];
    const node = graph.endNode(de);
    // A better way to this edge was found after this entry was queued.
    if (heap.lastKey > g + estimate(node) + 1e-6) continue;
    if (heap.lastKey >= bestTotal + slack) break;
    if (++expansions > MAX_EXPANSIONS) return null;

    // Can the route end on an edge that starts or ends here?
    targets.forEach((target, ti) => {
      const edge = target.edge;
      if (graph.edgeA[edge] === node) {
        const turn = turnSeconds(graph, de, edge * 2);
        if (turn >= 0) offer(ti, { total: g + turn + target.along * weightPerM[edge * 2] + target.offSeconds, kind: "chain", de, entry: edge * 2, dir: 0 });
      }
      if (graph.edgeB[edge] === node) {
        const turn = turnSeconds(graph, de, edge * 2 + 1);
        if (turn >= 0) {
          offer(ti, { total: g + turn + (graph.length[edge] - target.along) * weightPerM[edge * 2 + 1] + target.offSeconds, kind: "chain", de, entry: edge * 2 + 1, dir: 1 });
        }
      }
    });

    for (let k = graph.outStart[node]; k < graph.outStart[node + 1]; k++) {
      const next = graph.outList[k];
      const edge = next >> 1;
      if (costs.allowed[edge] !== 1) continue;
      const turn = turnSeconds(graph, de, next);
      if (turn < 0) continue;
      relax(next, g + turn + graph.length[edge] * weightPerM[next], de, -1);
    }
  }

  if (!Number.isFinite(bestTotal)) return null;

  // The pieces of each way found are read now, before the next search reuses the graph's scratch space.
  const results = byTarget.map((found, ti) => {
    if (!found || found.total > bestTotal + slack) return null;
    const target = targets[ti];
    if (found.kind === "direct") {
      const source = sources[found.source];
      return { total: found.total, pieces: [{ edge: source.edge, from: source.along, to: target.along }], source: found.source, endDir: found.dir };
    }
    const chain = [];
    let at = found.de;
    let source = -1;
    while (at !== -1) {
      chain.push(at);
      if (graph.prev[at] === -1) {
        source = graph.startSource[at];
        break;
      }
      at = graph.prev[at];
    }
    chain.reverse();
    const start = sources[source];
    const pieces = [];
    chain.forEach((de, index) => {
      const edge = de >> 1;
      const length = graph.length[edge];
      const forward = (de & 1) === 0;
      if (index === 0) pieces.push({ edge, from: start.along, to: forward ? length : 0 });
      else pieces.push({ edge, from: forward ? 0 : length, to: forward ? length : 0 });
    });
    const entryEdge = found.entry >> 1;
    pieces.push({ edge: entryEdge, from: found.dir === 0 ? 0 : graph.length[entryEdge], to: target.along });
    return { total: found.total, pieces, source, endDir: found.dir };
  });
  return results;
}

/** Appends a detail range, joining it to the one before when the value has not changed. */
function addRange(list, from, to, value, merge) {
  const last = list[list.length - 1];
  if (merge && last && last[2] === value && last[1] === from) last[1] = to;
  else list.push([from, to, value]);
}

/** The line, its length and time, and the details by stretch, from the pieces of a route. */
function assemble(graph, costs, pieces) {
  const coordinates = [];
  const details = { electrified: [], max_speed: [], road_environment: [], railway: [], distance: [], time: [] };
  let distanceM = 0;
  let durationS = 0;

  for (const { edge, from, to } of pieces) {
    if (from === to) continue;
    const points = graph.slice(edge, from, to);
    const startIndex = Math.max(0, coordinates.length - 1);
    const last = coordinates[coordinates.length - 1];
    const joined = last && last[0] === points[0][0] && last[1] === points[0][1];
    for (let i = joined ? 1 : 0; i < points.length; i++) coordinates.push(points[i]);
    const endIndex = coordinates.length - 1;
    if (endIndex <= startIndex) continue;

    const metres = Math.abs(to - from);
    const seconds = metres * costs.timePerM[edge];
    distanceM += metres;
    durationS += seconds;
    const flags = graph.flags[edge];
    addRange(details.electrified, startIndex, endIndex, ELECTRIFIED_NAMES[graph.elec[edge]], true);
    addRange(details.max_speed, startIndex, endIndex, Math.round(3.6 / costs.timePerM[edge]), true);
    addRange(details.road_environment, startIndex, endIndex, flags & FLAG.TUNNEL ? "tunnel" : flags & FLAG.BRIDGE ? "bridge" : "road", true);
    addRange(details.railway, startIndex, endIndex, KIND_NAMES[graph.kind[edge]], true);
    addRange(details.distance, startIndex, endIndex, Math.round(metres * 1000) / 1000, false);
    addRange(details.time, startIndex, endIndex, Math.round(seconds * 1000) / 1000, false);
  }
  return { coordinates, distanceM, durationS, details };
}

/**
 * Routes through the stops of a request: `{ points: [[lat, lng], …], modes: ["soft" | "hard", …], profile, filters }`.
 * Returns the line and its details, or `{ error }` with the reason there is none.
 */
function routeThrough(graph, request) {
  const started = performance.now();
  const { points, modes, profile = "train", filters } = request;
  // Where a train may reverse. A soft stop, by default, and any stop the request names.
  const reverses = points.map((_, i) => request.reverse?.[i] ?? (modes[i] ?? "soft") === "soft");
  const costs = edgeCostsFor(graph, profile, filters);
  if (costs.minWeightPerM === 0) return { error: "No track of that kind in the network" };

  const candidates = points.map((point, i) => snap(graph, costs, point, modes[i] ?? "soft"));
  const lost = candidates.findIndex((list) => list.length === 0);
  if (lost !== -1) {
    const radii = costs.narrowing ? FILTERED_SNAP_RADII_M : SNAP_RADII_M;
    return { error: `No ${costs.narrowing ? "track that fits the filters" : "track"} within ${radii[radii.length - 1]} m of stop ${lost + 1}` };
  }

  let sources = candidates[0].map((c) => ({
    edge: c.edge,
    along: c.along,
    offSeconds: c.offSeconds,
    dirs: [
      { d: 0, penalty: 0 },
      { d: 1, penalty: 0 },
    ],
    place: c,
  }));
  // Each place a leg may end is kept with the way it was reached, so the stop it settles on is the one that suits the
  // legs after it as well as the one before.
  for (let leg = 0; leg < points.length - 1; leg++) {
    const targets = candidates[leg + 1];
    const results = routeLeg(graph, costs, sources, targets);
    if (!results) return { error: `No route between stop ${leg + 1} and stop ${leg + 2}` };
    // The next leg leaves from where this one arrived. A train goes on in the way it was going, and may also
    // reverse where the stop allows it, at a cost.
    const next = [];
    results.forEach((result, ti) => {
      if (!result) return;
      const reached = targets[ti];
      const ahead = result.endDir;
      next.push({
        edge: reached.edge,
        along: reached.along,
        offSeconds: result.total,
        dirs: reverses[leg + 1] ? [{ d: ahead, penalty: 0 }, { d: 1 - ahead, penalty: REVERSE_SECONDS }] : [{ d: ahead, penalty: 0 }],
        place: reached,
        legPieces: result.pieces,
        from: sources[result.source],
      });
    });
    sources = next;
  }

  const final = sources.reduce((a, b) => (b.offSeconds < a.offSeconds ? b : a));
  const trail = [];
  for (let at = final; at && at.legPieces; at = at.from) trail.push(at);
  trail.reverse();
  const pieces = [];
  const snapped = [];
  const legM = [];
  trail.forEach((at, leg) => {
    if (leg === 0) snapped.push([at.from.place.lat, at.from.place.lng]);
    snapped.push([at.place.lat, at.place.lng]);
    pieces.push(...at.legPieces);
    legM.push(Math.round(at.legPieces.reduce((sum, piece) => sum + Math.abs(piece.to - piece.from), 0)));
  });

  const line = assemble(graph, costs, pieces);
  if (line.coordinates.length < 2) return { error: "The stops are on the same spot" };
  return {
    coordinates: line.coordinates,
    snapped,
    distanceM: line.distanceM,
    durationS: line.durationS,
    details: line.details,
    legs: points.length - 1,
    /** How long each leg is, in metres, so a caller can see which stop sends a leg the long way. */
    legM,
    tookMs: Math.round((performance.now() - started) * 10) / 10,
  };
}

/** The router, over one rail graph. A search uses the graph's scratch space, so one runs at a time. */
export class RSRailRouter {
  /** @param {import("./graph.js").RailGraph} graph */
  constructor(graph) {
    this.graph = graph;
  }

  /**
   * The line through the stops of a request, with its length, time and details by stretch, or `{ error }`
   * saying why there is none. The request is `{ points, modes, profile, filters }`, already checked.
   */
  route(request) {
    return routeThrough(this.graph, request);
  }
}
