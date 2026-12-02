/**
 * Joins track ends that stop just short of another track.
 *
 * In OpenStreetMap two ways are connected only where they share a node. In a station throat, where many tracks
 * meet, mappers often end a way a few metres from the track it joins, so the two look connected and are not. A
 * router that trusts the data then cannot go from one to the other, and finds a way round that can be 100 km long.
 *
 * A loose end is the end of a way that no other way uses. It is joined to the nearest other way when it is within
 * `joinM` of it, or within `reachM` and pointing at it, so a track that runs beside another is not joined across.
 * Where it meets the middle of a segment a new node is put there, shared by both ways. The end moves by a few metres.
 */

const M_PER_DEG = 111_320;
const CELL_DEG = 0.0003;

export const JOIN_M = 3;
export const REACH_M = 6;
const ALIGN_DEGREES = 35;
/** A way's heading at its end is taken from a point this far in, so a short last segment does not decide it. */
const HEADING_SPAN_M = 8;
/** A join this close to a segment's own end uses that node, not a new one. */
const NODE_M = 0.75;

const cellKey = (x, y) => `${x},${y}`;

/**
 * Joins the loose ends of `usable` (`{ refs, … }` per way) in place. Returns `coord` extended with the nodes it made,
 * and how many ends it joined.
 */
export function joinLooseEnds(usable, coord, { joinM = JOIN_M, reachM = REACH_M } = {}) {
  const uses = new Map();
  for (const { refs } of usable) for (const id of refs) uses.set(id, (uses.get(id) ?? 0) + 1);

  // Every segment of every way, by the cells it touches.
  const grid = new Map();
  const segments = [];
  usable.forEach((entry, w) => {
    for (let i = 0; i + 1 < entry.refs.length; i++) {
      const a = coord(entry.refs[i]);
      const b = coord(entry.refs[i + 1]);
      const at = segments.length;
      segments.push({ w, i });
      const x0 = Math.floor(Math.min(a[1], b[1]) / CELL_DEG);
      const x1 = Math.floor(Math.max(a[1], b[1]) / CELL_DEG);
      const y0 = Math.floor(Math.min(a[0], b[0]) / CELL_DEG);
      const y1 = Math.floor(Math.max(a[0], b[0]) / CELL_DEG);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const key = cellKey(x, y);
          const list = grid.get(key);
          if (list) list.push(at);
          else grid.set(key, [at]);
        }
      }
    }
  });

  const made = new Map();
  let nextId = -1;
  const place = (id) => made.get(id) ?? coord(id);
  const inserts = new Map(); // way index -> [{ i, t, id }]
  let joined = 0;

  /** The unit vector pointing out of the way at its end, or null for a way with no length. */
  const outward = (refs, atEnd, here, cos) => {
    const step = atEnd ? -1 : 1;
    let k = atEnd ? refs.length - 1 : 0;
    for (;;) {
      k += step;
      if (k < 0 || k >= refs.length) return null;
      const p = place(refs[k]);
      const dx = (here[1] - p[1]) * cos * M_PER_DEG;
      const dy = (here[0] - p[0]) * M_PER_DEG;
      const length = Math.hypot(dx, dy);
      if (length >= HEADING_SPAN_M || k === 0 || k === refs.length - 1) return length > 0 ? [dx / length, dy / length] : null;
    }
  };

  for (let w = 0; w < usable.length; w++) {
    const { refs } = usable[w];
    if (refs.length < 2 || refs[0] === refs[refs.length - 1]) continue;
    for (const atEnd of [false, true]) {
      const index = atEnd ? refs.length - 1 : 0;
      const id = refs[index];
      if (uses.get(id) !== 1) continue;
      const here = place(id);
      const cos = Math.cos((here[0] * Math.PI) / 180);
      const heading = outward(refs, atEnd, here, cos);

      let best = null;
      const cx = Math.floor(here[1] / CELL_DEG);
      const cy = Math.floor(here[0] / CELL_DEG);
      const seen = new Set();
      for (let y = cy - 1; y <= cy + 1; y++) {
        for (let x = cx - 1; x <= cx + 1; x++) {
          for (const at of grid.get(cellKey(x, y)) ?? []) {
            if (seen.has(at)) continue;
            seen.add(at);
            const seg = segments[at];
            if (seg.w === w) continue;
            const a = place(usable[seg.w].refs[seg.i]);
            const b = place(usable[seg.w].refs[seg.i + 1]);
            const ax = (a[1] - here[1]) * cos * M_PER_DEG;
            const ay = (a[0] - here[0]) * M_PER_DEG;
            const sx = (b[1] - a[1]) * cos * M_PER_DEG;
            const sy = (b[0] - a[0]) * M_PER_DEG;
            const len2 = sx * sx + sy * sy;
            if (len2 === 0) continue;
            const t = Math.min(1, Math.max(0, -(ax * sx + ay * sy) / len2));
            const px = ax + sx * t;
            const py = ay + sy * t;
            const d = Math.hypot(px, py);
            if (d > reachM) continue;
            if (d > joinM) {
              // Further out, only a track that is being run into counts, not one that runs alongside.
              if (!heading) continue;
              const along = (px * heading[0] + py * heading[1]) / d;
              if (along < Math.cos((ALIGN_DEGREES * Math.PI) / 180)) continue;
            }
            if (!best || d < best.d) best = { d, seg, t, len: Math.sqrt(len2) };
          }
        }
      }
      if (!best) continue;

      const target = usable[best.seg.w].refs;
      let joinId;
      if (best.t * best.len <= NODE_M) joinId = target[best.seg.i];
      else if ((1 - best.t) * best.len <= NODE_M) joinId = target[best.seg.i + 1];
      else {
        const a = place(target[best.seg.i]);
        const b = place(target[best.seg.i + 1]);
        joinId = nextId--;
        made.set(joinId, [a[0] + (b[0] - a[0]) * best.t, a[1] + (b[1] - a[1]) * best.t]);
        uses.set(joinId, 1);
        const list = inserts.get(best.seg.w) ?? [];
        list.push({ i: best.seg.i, t: best.t, id: joinId });
        inserts.set(best.seg.w, list);
      }
      if (joinId === id) continue;
      refs[index] = joinId;
      uses.delete(id);
      uses.set(joinId, (uses.get(joinId) ?? 0) + 1);
      joined++;
    }
  }

  for (const [w, list] of inserts) {
    list.sort((p, q) => p.i - q.i || p.t - q.t);
    const refs = usable[w].refs;
    const out = [];
    let next = 0;
    for (let i = 0; i < refs.length; i++) {
      out.push(refs[i]);
      while (next < list.length && list[next].i === i) out.push(list[next++].id);
    }
    usable[w].refs = out;
  }

  return { coord: (id) => place(id), joined };
}
