/**
 * Where lines split or join inside an area, from the passenger rail geometry.
 *
 * The lines come from OpenStreetMap ways, which end at a switch. A point where
 * three or more line ends meet (a line passing through counts twice) is a
 * junction candidate. Candidates a few tens of metres apart are one junction:
 * a crossover or a diamond is several switches. This reads the file the route
 * graph reads and writes nothing.
 */
import { existsSync, readFileSync } from "node:fs";
import { passengerRailFile } from "./passenger-rail.js";

const NODE_M = 4;
const MERGE_M = 45;
const MAX_AREA_DEG = 0.25;
const MAX_RESULTS = 300;

let cached = null;

/** Every line as `[[lon, lat], …]`. Read once and kept. */
export function loadRailLines(file = passengerRailFile()) {
  if (cached && cached.file === file) return cached.lines;
  if (!file || !existsSync(file)) return [];
  const payload = JSON.parse(readFileSync(file, "utf8"));
  const lines = Array.isArray(payload?.lines) ? payload.lines.filter((line) => Array.isArray(line) && line.length >= 2) : [];
  cached = { file, lines };
  return lines;
}

function metres(aLat, aLng, bLat, bLng) {
  const lat = ((aLat + bLat) / 2) * (Math.PI / 180);
  return Math.hypot((bLat - aLat) * 111_320, (bLng - aLng) * 111_320 * Math.cos(lat));
}

/** Ray casting. `polygon` is `[[lat, lng], …]`. */
export function insidePolygon(lat, lng, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [yi, xi] = polygon[i];
    const [yj, xj] = polygon[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Junction candidates inside `polygon` (`[[lat, lng], …]`, 3 to 60 points).
 * `markers` are the points already on the map (`{ id, name, lat, lng }`), so a
 * candidate on top of one can say which. Returns `{ junctions }` or `{ error }`.
 */
export function detectJunctions(lines, polygon, markers = []) {
  if (!Array.isArray(polygon) || polygon.length < 3 || polygon.length > 60) return { error: "draw an area of 3 to 60 points" };
  const ring = polygon.map((point) => [Number(point?.[0]), Number(point?.[1])]);
  if (!ring.every(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng))) return { error: "the area has a bad point" };
  const south = Math.min(...ring.map((p) => p[0]));
  const north = Math.max(...ring.map((p) => p[0]));
  const west = Math.min(...ring.map((p) => p[1]));
  const east = Math.max(...ring.map((p) => p[1]));
  if (north - south > MAX_AREA_DEG || east - west > MAX_AREA_DEG) return { error: "that area is too large, draw a smaller one" };

  const latCell = NODE_M / 111_320;
  const lngCell = NODE_M / (111_320 * Math.cos(((north + south) / 2) * (Math.PI / 180)));
  const pad = 0.002;
  const nodes = new Map();
  const key = (lat, lng) => `${Math.round(lat / latCell)}:${Math.round(lng / lngCell)}`;
  const touch = (lat, lng, weight) => {
    const k = key(lat, lng);
    let node = nodes.get(k);
    if (!node) {
      node = { latSum: 0, lngSum: 0, count: 0, degree: 0, ends: 0 };
      nodes.set(k, node);
    }
    node.latSum += lat;
    node.lngSum += lng;
    node.count += 1;
    node.degree += weight;
    return node;
  };

  const passes = [];
  for (const line of lines) {
    let near = false;
    for (const [lng, lat] of line) {
      if (lat >= south - pad && lat <= north + pad && lng >= west - pad && lng <= east + pad) {
        near = true;
        break;
      }
    }
    if (!near) continue;
    const first = line[0];
    const last = line[line.length - 1];
    touch(first[1], first[0], 1).ends += 1;
    touch(last[1], last[0], 1).ends += 1;
    for (let i = 1; i < line.length - 1; i++) passes.push(line[i]);
  }
  // A line that runs through a node another line ends on is a T: it counts twice.
  for (const [lng, lat] of passes) {
    const node = nodes.get(key(lat, lng));
    if (node && node.ends > 0) node.degree += 2;
  }

  const found = [];
  for (const node of nodes.values()) {
    if (node.degree < 3) continue;
    const lat = node.latSum / node.count;
    const lng = node.lngSum / node.count;
    if (!insidePolygon(lat, lng, ring)) continue;
    found.push({ lat, lng, degree: node.degree });
  }

  // One junction is often several switches a few tens of metres apart.
  const groups = [];
  for (const point of found) {
    const group = groups.find((g) => g.points.some((p) => metres(p.lat, p.lng, point.lat, point.lng) <= MERGE_M));
    if (group) group.points.push(point);
    else groups.push({ points: [point] });
  }
  const junctions = groups
    .map((group) => {
      const lat = group.points.reduce((sum, p) => sum + p.lat, 0) / group.points.length;
      const lng = group.points.reduce((sum, p) => sum + p.lng, 0) / group.points.length;
      let nearest = null;
      let nearestM = Infinity;
      for (const marker of markers) {
        const d = metres(lat, lng, marker.lat, marker.lng);
        if (d < nearestM) {
          nearest = marker;
          nearestM = d;
        }
      }
      return {
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        switches: group.points.length,
        degree: Math.max(...group.points.map((p) => p.degree)),
        ...(nearest && nearestM <= 60
          ? { existing: { id: nearest.id, name: nearest.name || "", kind: nearest.kind || "", metres: Math.round(nearestM) } }
          : {}),
      };
    })
    .sort((a, b) => b.degree - a.degree || b.switches - a.switches)
    .slice(0, MAX_RESULTS);
  return { junctions };
}
