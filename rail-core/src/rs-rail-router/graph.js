/**
 * The rail graph in memory, and the geometry the router asks of it.
 *
 * An edge runs from junction `a` to junction `b` along its own points. A *directed edge* is a number:
 * `2 * edge` runs a to b, and `2 * edge + 1` runs b to a. Positions along an edge are in metres from `a`.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { GRAPH_FORMAT, GRAPH_VERSION } from "./graph-format.js";
import { FLAG } from "./way-attributes.js";

const M_PER_DEG = 111_320;
/** How far along an edge the heading at each end is taken, so a short kink does not decide it. */
const HEADING_SPAN_M = 25;
/** Cells for finding the nearest track, about 220 m. */
const CELL_DEG = 0.002;

/** Track flagged as one of these is not a neighbour on a running line: a siding, or a crossover between lines. */
const FLAGS_NOT_BESIDE = FLAG.SERVICE | FLAG.CROSSOVER;

const cellKey = (x, y) => (y + 100_000) * 1_000_000 + (x + 100_000);

export class RailGraph {
  constructor(data) {
    if (data?.format !== GRAPH_FORMAT) throw new Error("this is not an RSRailRouter graph file");
    if (data.version !== GRAPH_VERSION) {
      throw new Error(
        `the graph file is version ${data.version} and this router reads version ${GRAPH_VERSION}. ` +
          "Rebuild it with: npm run build-rs-rail-graph -- <great-britain.osm.pbf>, and restart the router if it is running",
      );
    }
    const { edges, geom } = data;
    this.source = data.source ?? {};
    this.edgeCount = edges.a.length;
    this.edgeA = Int32Array.from(edges.a);
    this.edgeB = Int32Array.from(edges.b);
    this.way = Float64Array.from(edges.way);
    this.kind = Uint8Array.from(edges.kind);
    this.speed = Uint16Array.from(edges.speed);
    this.flags = Uint8Array.from(edges.flags);
    this.usage = Uint8Array.from(edges.usage);
    this.elec = Uint8Array.from(edges.elec);
    this.volt = Uint32Array.from(edges.volt);
    this.freq = Uint16Array.from(edges.freq);
    this.gauge = Uint16Array.from(edges.gauge);
    // How much of each edge is on the right-hand track of a pair, going forward and going back, from 0 to 255.
    this.sideFwd = Uint8Array.from(edges.sideFwd ?? new Array(this.edgeCount).fill(0));
    this.sideBwd = Uint8Array.from(edges.sideBwd ?? new Array(this.edgeCount).fill(0));
    this.gOff = Int32Array.from(edges.geomStart);
    this.gLat = Float64Array.from(geom.lat);
    this.gLng = Float64Array.from(geom.lng);
    this.junctionCount = data.counts.junctions;

    this.#buildJunctions();
    this.#buildLengths();
    this.#buildHeadings();
    this.#buildAdjacency();
    this.#buildGrid();

    // Scratch space for one search. A search runs start to finish with nothing else in between.
    this.dist = new Float64Array(this.edgeCount * 2);
    this.prev = new Int32Array(this.edgeCount * 2);
    this.startSource = new Int32Array(this.edgeCount * 2);
    this.stamp = new Uint32Array(this.edgeCount * 2);
    this.generation = 0;
  }

  #buildJunctions() {
    this.jLat = new Float64Array(this.junctionCount);
    this.jLng = new Float64Array(this.junctionCount);
    for (let e = 0; e < this.edgeCount; e++) {
      const first = this.gOff[e];
      const last = this.gOff[e + 1] - 1;
      this.jLat[this.edgeA[e]] = this.gLat[first];
      this.jLng[this.edgeA[e]] = this.gLng[first];
      this.jLat[this.edgeB[e]] = this.gLat[last];
      this.jLng[this.edgeB[e]] = this.gLng[last];
    }
  }

  #buildLengths() {
    const n = this.gLat.length;
    this.gCum = new Float64Array(n);
    this.length = new Float64Array(this.edgeCount);
    for (let e = 0; e < this.edgeCount; e++) {
      const from = this.gOff[e];
      const to = this.gOff[e + 1];
      let total = 0;
      this.gCum[from] = 0;
      for (let i = from + 1; i < to; i++) {
        total += segmentMetres(this.gLat[i - 1], this.gLng[i - 1], this.gLat[i], this.gLng[i]);
        this.gCum[i] = total;
      }
      this.length[e] = total;
    }
  }

  /** Unit vectors for the way each edge leaves `a` and arrives at `b`: [startX, startY, endX, endY] per edge. */
  #buildHeadings() {
    this.heading = new Float32Array(this.edgeCount * 4);
    for (let e = 0; e < this.edgeCount; e++) {
      const from = this.gOff[e];
      const last = this.gOff[e + 1] - 1;
      let at = from + 1;
      while (at < last && this.gCum[at] - this.gCum[from] < HEADING_SPAN_M) at++;
      const start = unit(this.gLat[from], this.gLng[from], this.gLat[at], this.gLng[at]);
      at = last - 1;
      while (at > from && this.gCum[last] - this.gCum[at] < HEADING_SPAN_M) at--;
      const end = unit(this.gLat[at], this.gLng[at], this.gLat[last], this.gLng[last]);
      this.heading.set([start[0], start[1], end[0], end[1]], e * 4);
    }
  }

  /** The directed edges that leave each junction, in one list. */
  #buildAdjacency() {
    const counts = new Int32Array(this.junctionCount + 1);
    for (let e = 0; e < this.edgeCount; e++) {
      counts[this.edgeA[e] + 1]++;
      counts[this.edgeB[e] + 1]++;
    }
    for (let j = 0; j < this.junctionCount; j++) counts[j + 1] += counts[j];
    this.outStart = counts;
    this.outList = new Int32Array(this.edgeCount * 2);
    const fill = counts.slice(0, this.junctionCount);
    for (let e = 0; e < this.edgeCount; e++) {
      this.outList[fill[this.edgeA[e]]++] = e * 2;
      this.outList[fill[this.edgeB[e]]++] = e * 2 + 1;
    }
  }

  #buildGrid() {
    const n = this.gLat.length;
    this.edgeOfPoint = new Int32Array(n);
    for (let e = 0; e < this.edgeCount; e++) this.edgeOfPoint.fill(e, this.gOff[e], this.gOff[e + 1]);

    const cellIndex = new Map();
    const eachCell = (i, visit) => {
      const lat1 = this.gLat[i];
      const lat2 = this.gLat[i + 1];
      const lng1 = this.gLng[i];
      const lng2 = this.gLng[i + 1];
      const x0 = Math.floor(Math.min(lng1, lng2) / CELL_DEG);
      const x1 = Math.floor(Math.max(lng1, lng2) / CELL_DEG);
      const y0 = Math.floor(Math.min(lat1, lat2) / CELL_DEG);
      const y1 = Math.floor(Math.max(lat1, lat2) / CELL_DEG);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) visit(cellKey(x, y));
    };
    const isSegment = (i) => i + 1 < n && this.edgeOfPoint[i] === this.edgeOfPoint[i + 1];

    const sizes = [];
    for (let i = 0; i + 1 < n; i++) {
      if (!isSegment(i)) continue;
      eachCell(i, (key) => {
        let at = cellIndex.get(key);
        if (at === undefined) {
          at = sizes.length;
          cellIndex.set(key, at);
          sizes.push(0);
        }
        sizes[at]++;
      });
    }
    const start = new Int32Array(sizes.length + 1);
    for (let c = 0; c < sizes.length; c++) start[c + 1] = start[c] + sizes[c];
    const next = start.slice(0, sizes.length);
    const items = new Int32Array(start[sizes.length]);
    for (let i = 0; i + 1 < n; i++) {
      if (!isSegment(i)) continue;
      eachCell(i, (key) => {
        items[next[cellIndex.get(key)]++] = i;
      });
    }
    this.cellIndex = cellIndex;
    this.cellStart = start;
    this.cellItems = items;
  }

  startNode(de) {
    return de & 1 ? this.edgeB[de >> 1] : this.edgeA[de >> 1];
  }

  endNode(de) {
    return de & 1 ? this.edgeA[de >> 1] : this.edgeB[de >> 1];
  }

  /** The cosine of the angle between arriving on directed edge `de` and leaving on `de2`. 1 is straight on. */
  turnCosine(de, de2) {
    const h = this.heading;
    const e1 = (de >> 1) * 4;
    const e2 = (de2 >> 1) * 4;
    // Arriving on the forward direction ends with (endX, endY). Backward ends with (-startX, -startY).
    const ax = de & 1 ? -h[e1] : h[e1 + 2];
    const ay = de & 1 ? -h[e1 + 1] : h[e1 + 3];
    // Leaving on the forward direction starts with (startX, startY). Backward starts with (-endX, -endY).
    const bx = de2 & 1 ? -h[e2 + 2] : h[e2];
    const by = de2 & 1 ? -h[e2 + 3] : h[e2 + 1];
    // A zero-length edge has no heading, so it neither turns nor straightens.
    if ((ax === 0 && ay === 0) || (bx === 0 && by === 0)) return 1;
    return ax * bx + ay * by;
  }

  /** The edge's geometry between two positions along it, as [lat, lng] pairs, in the order `from` to `to`. */
  slice(edge, from, to) {
    const first = this.gOff[edge];
    const last = this.gOff[edge + 1] - 1;
    const base = this.gCum[first];
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    const out = [this.pointAt(edge, lo)];
    for (let i = this.#locate(edge, lo).index + 1; i <= last; i++) {
      const along = this.gCum[i] - base;
      if (along >= hi) break;
      if (along > lo) out.push([this.gLat[i], this.gLng[i]]);
    }
    if (hi > lo) out.push(this.pointAt(edge, hi));
    if (from > to) out.reverse();
    return out;
  }

  /** The point at a position along an edge and the way the track runs there, as [lat, lng, east, north] (a unit vector). */
  frameAt(edge, along) {
    const first = this.gOff[edge];
    const last = this.gOff[edge + 1] - 1;
    const where = this.#locate(edge, along);
    const [lat, lng] = this.#pointOn(where, first, last, this.gCum[first], along);
    if (last === first) return [lat, lng, 0, 0];
    const i = where.index;
    const [east, north] = unit(this.gLat[i], this.gLng[i], this.gLat[i + 1], this.gLng[i + 1]);
    return [lat, lng, east, north];
  }

  /**
   * Whether there is track running beside a place, on its left, its right, or both: 1 for the left and 2 for the
   * right, of a track heading (east, north). Beside means between `minM` and `maxM` away and nearly parallel.
   * Track of `edge` itself, sidings and crossovers do not count, and nor does track of another kind.
   */
  sidesAt(lat, lng, east, north, edge, minM, maxM, maxSine) {
    const cos = Math.cos((lat * Math.PI) / 180);
    const dLat = maxM / M_PER_DEG;
    const dLng = maxM / (M_PER_DEG * Math.max(cos, 0.01));
    const x0 = Math.floor((lng - dLng) / CELL_DEG);
    const x1 = Math.floor((lng + dLng) / CELL_DEG);
    const y0 = Math.floor((lat - dLat) / CELL_DEG);
    const y1 = Math.floor((lat + dLat) / CELL_DEG);
    const ignored = FLAGS_NOT_BESIDE;
    let sides = 0;
    for (let y = y0; y <= y1 && sides !== 3; y++) {
      for (let x = x0; x <= x1 && sides !== 3; x++) {
        const cell = this.cellIndex.get(cellKey(x, y));
        if (cell === undefined) continue;
        for (let k = this.cellStart[cell]; k < this.cellStart[cell + 1]; k++) {
          const i = this.cellItems[k];
          const other = this.edgeOfPoint[i];
          if (other === edge || this.flags[other] & ignored || this.kind[other] !== this.kind[edge]) continue;
          const ax = (this.gLng[i] - lng) * cos * M_PER_DEG;
          const ay = (this.gLat[i] - lat) * M_PER_DEG;
          const sx = (this.gLng[i + 1] - this.gLng[i]) * cos * M_PER_DEG;
          const sy = (this.gLat[i + 1] - this.gLat[i]) * M_PER_DEG;
          const len = Math.hypot(sx, sy);
          if (len < 1e-6) continue;
          // Nearly parallel to this track: the sine of the angle between them is small.
          if (Math.abs(east * (sy / len) - north * (sx / len)) > maxSine) continue;
          const t = Math.min(1, Math.max(0, -(ax * sx + ay * sy) / (len * len)));
          const px = ax + sx * t;
          const py = ay + sy * t;
          const away = Math.hypot(px, py);
          if (away < minM || away > maxM) continue;
          // Left of the way the track runs is where the cross product of heading and offset is positive.
          sides |= east * py - north * px > 0 ? 1 : 2;
          if (sides === 3) break;
        }
      }
    }
    return sides;
  }

  /** The point at a position along an edge. */
  pointAt(edge, along) {
    const first = this.gOff[edge];
    const last = this.gOff[edge + 1] - 1;
    const where = this.#locate(edge, along);
    return this.#pointOn(where, first, last, this.gCum[first], along);
  }

  /** The segment (as its first point's index) holding a position, by binary search. */
  #locate(edge, along) {
    const first = this.gOff[edge];
    const last = this.gOff[edge + 1] - 1;
    const base = this.gCum[first];
    let lo = first;
    let hi = last - 1;
    if (hi < lo) return { index: first };
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.gCum[mid] - base <= along) lo = mid;
      else hi = mid - 1;
    }
    return { index: lo };
  }

  #pointOn(where, first, last, base, along) {
    const i = where.index;
    if (last === first) return [this.gLat[first], this.gLng[first]];
    const segment = this.gCum[i + 1] - this.gCum[i];
    const t = segment > 0 ? Math.min(1, Math.max(0, (along - (this.gCum[i] - base)) / segment)) : 0;
    return [this.gLat[i] + (this.gLat[i + 1] - this.gLat[i]) * t, this.gLng[i] + (this.gLng[i + 1] - this.gLng[i]) * t];
  }

  /**
   * The closest points on allowed edges to a place, nearest first: at most `limit`, each within `radiusM`.
   * One entry per edge. `along` is where on that edge, in metres from its `a` end.
   */
  nearest(lat, lng, radiusM, isAllowed, limit = 6) {
    const cos = Math.cos((lat * Math.PI) / 180);
    const dLat = radiusM / M_PER_DEG;
    const dLng = radiusM / (M_PER_DEG * Math.max(cos, 0.01));
    const x0 = Math.floor((lng - dLng) / CELL_DEG);
    const x1 = Math.floor((lng + dLng) / CELL_DEG);
    const y0 = Math.floor((lat - dLat) / CELL_DEG);
    const y1 = Math.floor((lat + dLat) / CELL_DEG);
    const best = new Map();
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const cell = this.cellIndex.get(cellKey(x, y));
        if (cell === undefined) continue;
        for (let k = this.cellStart[cell]; k < this.cellStart[cell + 1]; k++) {
          const i = this.cellItems[k];
          const edge = this.edgeOfPoint[i];
          if (!isAllowed(edge)) continue;
          const ax = (this.gLng[i] - lng) * cos * M_PER_DEG;
          const ay = (this.gLat[i] - lat) * M_PER_DEG;
          const bx = (this.gLng[i + 1] - lng) * cos * M_PER_DEG;
          const by = (this.gLat[i + 1] - lat) * M_PER_DEG;
          const sx = bx - ax;
          const sy = by - ay;
          const len2 = sx * sx + sy * sy;
          const t = len2 > 0 ? Math.min(1, Math.max(0, -(ax * sx + ay * sy) / len2)) : 0;
          const px = ax + sx * t;
          const py = ay + sy * t;
          const distM = Math.hypot(px, py);
          if (distM > radiusM) continue;
          const kept = best.get(edge);
          if (!kept || distM < kept.distM) {
            const along = this.gCum[i] - this.gCum[this.gOff[edge]] + t * Math.sqrt(len2);
            best.set(edge, { edge, distM, along, lat: this.gLat[i] + (this.gLat[i + 1] - this.gLat[i]) * t, lng: this.gLng[i] + (this.gLng[i + 1] - this.gLng[i]) * t });
          }
        }
      }
    }
    return [...best.values()].sort((p, q) => p.distM - q.distM).slice(0, limit);
  }
}

export function segmentMetres(lat1, lng1, lat2, lng2) {
  const cos = Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  return Math.hypot((lng2 - lng1) * cos * M_PER_DEG, (lat2 - lat1) * M_PER_DEG);
}

/** A unit vector (east, north) from one point to another, or zeros when they are the same place. */
function unit(lat1, lng1, lat2, lng2) {
  const cos = Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  const x = (lng2 - lng1) * cos * M_PER_DEG;
  const y = (lat2 - lat1) * M_PER_DEG;
  const length = Math.hypot(x, y);
  return length > 1e-6 ? [x / length, y / length] : [0, 0];
}

/** Reads a graph file written by `writeRailGraph`. */
export function loadRailGraphFile(file) {
  const data = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
  return new RailGraph(data);
}
