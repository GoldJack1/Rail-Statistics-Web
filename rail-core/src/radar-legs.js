/**
 * The track between two of a radar train's timing points. A leg is routed once, on a worker thread,
 * and kept: the same few thousand legs are run all day. A request never waits for the routing; a leg
 * not drawn yet is answered null, and the client asks again.
 */
import { Worker } from "node:worker_threads";

export const MAX_LEGS = 4000;
const REMEMBERED = 40_000;
/** Longer than this between two timing points is not routed: it costs too much and is not a normal leg. */
const MAX_LEG_M = 250_000;
const MIN_LEG_M = 150;
const SIZE = Math.min(4, Math.max(1, Number(process.env.RADAR_LEG_WORKERS) || 2));

const metres = (a, b) => {
  const lat = ((a[0] + b[0]) / 2) * (Math.PI / 180);
  return Math.hypot((b[0] - a[0]) * 111_320, (b[1] - a[1]) * 111_320 * Math.cos(lat));
};

/** Douglas-Peucker: drops points that are within `tolerance` metres of the line without them, and rounds. */
export function simplify(path, tolerance = 12) {
  const keep = new Uint8Array(path.length);
  keep[0] = keep[path.length - 1] = 1;
  const stack = [[0, path.length - 1]];
  const cos = Math.cos((path[0][0] * Math.PI) / 180);
  const xy = path.map((p) => [p[1] * 111_320 * cos, p[0] * 111_320]);
  while (stack.length) {
    const [from, to] = stack.pop();
    const [ax, ay] = xy[from];
    const dx = xy[to][0] - ax;
    const dy = xy[to][1] - ay;
    const length = dx * dx + dy * dy;
    let worst = tolerance;
    let at = -1;
    for (let i = from + 1; i < to; i++) {
      const t = length ? Math.max(0, Math.min(1, ((xy[i][0] - ax) * dx + (xy[i][1] - ay) * dy) / length)) : 0;
      const off = Math.hypot(xy[i][0] - ax - dx * t, xy[i][1] - ay - dy * t);
      if (off > worst) {
        worst = off;
        at = i;
      }
    }
    if (at >= 0) {
      keep[at] = 1;
      stack.push([from, at], [at, to]);
    }
  }
  const round = (v) => Math.round(v * 1e5) / 1e5;
  return path.filter((_, i) => keep[i]).map((p) => [round(p[0]), round(p[1])]);
}

/**
 * The line thinned as `simplify` does, with a third item on each point: the line speed in km/h of the
 * stretch that ends there (0 when not known). A change of speed is always kept.
 */
export function speedShape(path, speeds, tolerance = 12) {
  if (!speeds?.length) return simplify(path, tolerance).map((p) => [...p, 0]);
  const out = [];
  for (const [from, to, kph] of speeds) {
    const run = simplify(path.slice(from, to + 1), tolerance);
    if (!out.length) out.push([...run[0], kph]);
    for (let i = 1; i < run.length; i++) out.push([...run[i], kph]);
  }
  return out;
}

/** `[lat1, lng1, lat2, lng2]` as numbers, or null when it is not a leg. */
function readLeg(value) {
  if (!Array.isArray(value) || value.length !== 4) return null;
  const leg = value.map(Number);
  if (!leg.every(Number.isFinite) || Math.abs(leg[0]) > 90 || Math.abs(leg[2]) > 90) return null;
  return leg;
}

export function createRadarLegs({ size = SIZE, script = new URL("./radar-leg-worker.js", import.meta.url) } = {}) {
  const shapes = new Map();
  const queued = new Set();
  const workers = Array.from({ length: size }, () => null);
  let next = 0;

  function start(slot) {
    const worker = new Worker(script);
    const entry = { worker, keys: new Set() };
    worker.on("message", ({ key, shape }) => {
      entry.keys.delete(key);
      queued.delete(key);
      if (!entry.keys.size) worker.unref();
      shapes.set(key, shape);
      if (shapes.size > REMEMBERED) shapes.delete(shapes.keys().next().value);
    });
    const gone = () => {
      if (workers[slot] === entry) workers[slot] = null;
      for (const key of entry.keys) queued.delete(key);
      entry.keys.clear();
    };
    worker.on("error", gone);
    worker.on("exit", gone);
    worker.unref();
    workers[slot] = entry;
    return entry;
  }

  /** One answer for each leg asked for: its line, `[]` when it has none, or null while it is being drawn. */
  function lookup(legs) {
    return legs.slice(0, MAX_LEGS).map((value) => {
      const leg = readLeg(value);
      if (!leg) return [];
      const length = metres([leg[0], leg[1]], [leg[2], leg[3]]);
      if (length < MIN_LEG_M || length > MAX_LEG_M) return [];
      const key = leg.join(",");
      const held = shapes.get(key);
      if (held) return held;
      if (!queued.has(key)) {
        const slot = next++ % size;
        const entry = workers[slot] ?? start(slot);
        queued.add(key);
        entry.keys.add(key);
        // Keep the process alive while a line is owed; an idle worker must not hold it open.
        entry.worker.ref();
        entry.worker.postMessage({ key, leg });
      }
      return null;
    });
  }

  const close = () => Promise.all(workers.filter(Boolean).map((entry) => entry.worker.terminate()));

  return { lookup, close, waiting: () => queued.size };
}

export const radarLegs = createRadarLegs();
