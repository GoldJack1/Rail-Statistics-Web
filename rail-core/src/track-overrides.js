/**
 * Hand edits to our own rail geometry, kept apart from the imported file.
 *
 * gb-passenger-rail.json is regenerated, so nothing edited by hand lives in it.
 * config/track-overrides.json says what to change when the route graph is built:
 *   added   lines drawn by hand, by id
 *   edited  a replacement for an imported line, by that line's id
 *   hidden  imported line ids left out
 * An imported line is named by its two ends and its point count, so a line that
 * the import leaves alone keeps its edit when the file is regenerated.
 * Read on each request, as the other config files are. TRACK_OVERRIDES_PATH
 * overrides the location and TRACK_OVERRIDES_MIRROR_PATHS (comma separated)
 * gets a copy of each save.
 */
import { copyFileSync, existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PATH = () => process.env.TRACK_OVERRIDES_PATH || join(HERE, "../config/track-overrides.json");
const MAX_POINTS = 2000;
const MAX_CHANGES = 100;

let cache = { path: "", stamp: -1, body: { added: {}, edited: {}, hidden: [] } };

function readBody() {
  const path = PATH();
  try {
    const stamp = statSync(path).mtimeMs;
    if (cache.path === path && cache.stamp === stamp) return cache.body;
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    const body = {
      added: parsed?.added && typeof parsed.added === "object" ? parsed.added : {},
      edited: parsed?.edited && typeof parsed.edited === "object" ? parsed.edited : {},
      hidden: Array.isArray(parsed?.hidden) ? parsed.hidden.map(String) : [],
    };
    cache = { path, stamp, body };
    return body;
  } catch {
    return { added: {}, edited: {}, hidden: [] };
  }
}

/** Changes whenever the file does, 0 when there is none. */
export function trackOverridesStamp() {
  readBody();
  return cache.stamp > 0 ? cache.stamp : 0;
}

const r5 = (n) => (Math.round(n * 1e5) / 1e5).toFixed(5);

/** A stable name for an imported line: `[[lon, lat], …]` as the file has it. */
export function lineId(line) {
  const a = line[0];
  const b = line[line.length - 1];
  return `${r5(a[1])},${r5(a[0])}|${r5(b[1])},${r5(b[0])}|${line.length}`;
}

/** TIPLOCs a hand edit is limited to, or undefined for every service. */
function cleanOnly(value) {
  if (!Array.isArray(value)) return undefined;
  const out = [...new Set(value.map((item) => String(item || "").trim().toUpperCase()).filter((item) => /^[A-Z0-9]{2,12}$/.test(item)))].slice(0, 8);
  return out.length ? out : undefined;
}

/** True when an edit applies to a service that calls at (or passes) these TIPLOCs. No limit means every service. */
export function appliesTo(item, tiplocs) {
  const only = Array.isArray(item?.only) ? item.only : [];
  if (!only.length || !tiplocs) return true;
  return only.some((code) => tiplocs.has(String(code).toUpperCase()));
}

function toLonLat(points) {
  return points.map(([lat, lng]) => [lng, lat]);
}

/** The lines the graph is built from: imported, minus hidden, edited ones swapped, plus added. */
export function effectiveLines(baseLines) {
  const { added, edited, hidden } = readBody();
  const gone = new Set(hidden);
  const out = [];
  for (const line of baseLines) {
    const id = lineId(line);
    if (gone.has(id)) continue;
    const edit = edited[id];
    out.push(edit && Array.isArray(edit.points) && edit.points.length >= 2 ? toLonLat(edit.points) : line);
  }
  for (const item of Object.values(added)) {
    if (Array.isArray(item?.points) && item.points.length >= 2) out.push(toLonLat(item.points));
  }
  return out;
}

/**
 * The lines a service calling or passing `tiplocs` runs on: as effectiveLines, but a hand edit limited
 * to certain TIPLOCs is left out unless the service meets one of them.
 */
export function effectiveLinesFor(baseLines, tiplocs) {
  const { added, edited, hidden } = readBody();
  const gone = new Set(hidden);
  const out = [];
  for (const line of baseLines) {
    const id = lineId(line);
    if (gone.has(id)) continue;
    const edit = edited[id];
    const swap = edit && Array.isArray(edit.points) && edit.points.length >= 2 && appliesTo(edit, tiplocs);
    out.push(swap ? toLonLat(edit.points) : line);
  }
  for (const item of Object.values(added)) {
    if (Array.isArray(item?.points) && item.points.length >= 2 && appliesTo(item, tiplocs)) out.push(toLonLat(item.points));
  }
  return out;
}

/** Names the set of limited hand edits that apply to these TIPLOCs, so a network built for it can be kept. */
export function restrictedKey(tiplocs) {
  const { added, edited } = readBody();
  const ids = [];
  for (const [id, item] of [...Object.entries(added), ...Object.entries(edited)]) {
    if (Array.isArray(item?.only) && item.only.length && appliesTo(item, tiplocs)) ids.push(id);
  }
  return ids.sort().join(",");
}

/**
 * The hand-drawn and reshaped lines for the maps to draw, as `[lat, lng]` points, and `masks`: the
 * imported lines they replace or that were hidden, for the maps to take out of their tiles.
 */
export function publicTrackOverrides(baseLines = []) {
  const { added, edited, hidden } = readBody();
  const out = { added: [], edited: [], masks: [], revision: trackOverridesStamp() };
  for (const [id, item] of Object.entries(added)) {
    if (Array.isArray(item?.points) && item.points.length >= 2) out.added.push({ id, points: item.points, ...(item.name ? { name: item.name } : {}) });
  }
  for (const [id, item] of Object.entries(edited)) {
    if (Array.isArray(item?.points) && item.points.length >= 2) out.edited.push({ id, points: item.points });
  }
  // The map tiles cannot be edited, so the old track of a reshaped or hidden line is sent for the
  // maps to take out of the tiles they draw.
  const maskIds = new Set([...Object.keys(edited), ...hidden]);
  if (maskIds.size && baseLines.length) {
    for (const line of baseLines) {
      if (maskIds.has(lineId(line))) out.masks.push(line.map(([lng, lat]) => [lat, lng]));
    }
  }
  return out;
}

/**
 * Each reshaped imported line with the line it replaced, as `[lat, lng]` points. `baseLines` are
 * the imported `[[lon, lat], …]` lines. A line the import no longer has is left out.
 */
export function editedPairs(baseLines) {
  const { edited } = readBody();
  const ids = Object.keys(edited);
  if (!ids.length) return [];
  const want = new Set(ids);
  const pairs = [];
  for (const line of baseLines) {
    const id = lineId(line);
    if (!want.has(id)) continue;
    const points = edited[id]?.points;
    if (Array.isArray(points) && points.length >= 2) pairs.push({ original: line.map(([lng, lat]) => [lat, lng]), edited: points, only: edited[id]?.only ?? [] });
  }
  return pairs;
}

/** Added and edited lines as `[lat, lng]` points, with a stamp that changes when the file does. */
export function overrideLines(tiplocs) {
  const { added, edited } = readBody();
  const lines = [];
  for (const item of [...Object.values(added), ...Object.values(edited)]) {
    if (Array.isArray(item?.points) && item.points.length >= 2 && appliesTo(item, tiplocs)) lines.push(item.points);
  }
  return { lines, stamp: trackOverridesStamp() };
}

/** True when a line has a point in the box or runs across it between two points, as a long straight run does. */
function inBox(points, { west, south, east, north }) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const [lat, lng] of points) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat >= south && lat <= north && lng >= west && lng <= east) return true;
  }
  if (maxLat < south || minLat > north || maxLng < west || minLng > east) return false;
  for (let i = 1; i < points.length; i++) {
    if (segmentCrossesBox(points[i - 1], points[i], west, south, east, north)) return true;
  }
  return false;
}

/** Liang-Barsky: does the straight piece between two points cross the box. */
function segmentCrossesBox(a, b, west, south, east, north) {
  let t0 = 0;
  let t1 = 1;
  const dLat = b[0] - a[0];
  const dLng = b[1] - a[1];
  const edges = [
    [-dLng, a[1] - west],
    [dLng, east - a[1]],
    [-dLat, a[0] - south],
    [dLat, north - a[0]],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return true;
}

/**
 * Lines in a box for the editor, as `[lat, lng]` points. `source` says which
 * kind each is: imported, edited, hidden or added.
 */
export function listTracks(baseLines, box, limit = 12000) {
  const { added, edited, hidden } = readBody();
  const gone = new Set(hidden);
  const lines = [];
  for (const line of baseLines) {
    if (lines.length >= limit) break;
    const points = line.map(([lng, lat]) => [lat, lng]);
    if (!inBox(points, box)) continue;
    const id = lineId(line);
    const edit = edited[id];
    if (edit && Array.isArray(edit.points)) lines.push({ id, source: "edited", points: edit.points, ...(edit.only?.length ? { only: edit.only } : {}), ...(gone.has(id) ? { hidden: true } : {}) });
    else lines.push({ id, source: gone.has(id) ? "hidden" : "imported", points, ...(gone.has(id) ? { hidden: true } : {}) });
  }
  for (const [id, item] of Object.entries(added)) {
    if (Array.isArray(item?.points) && inBox(item.points, box)) {
      lines.push({ id, source: "added", points: item.points, ...(item.name ? { name: item.name } : {}), ...(item.only?.length ? { only: item.only } : {}) });
    }
  }
  return lines;
}

function writeFile(path, body) {
  if (existsSync(path)) copyFileSync(path, `${path}.bak`);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(body)}\n`);
  renameSync(tmp, path);
}

function cleanPoints(value) {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_POINTS) return null;
  const points = [];
  for (const point of value) {
    const lat = Number(point?.[0]);
    const lng = Number(point?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 49 || lat > 61 || lng < -9 || lng > 2.5) return null;
    points.push([Number(lat.toFixed(6)), Number(lng.toFixed(6))]);
  }
  return points;
}

/**
 * Admin save. `add` is `[{ points, name? }]`; `edit` is `[{ id, points }]` (an
 * imported line gets a replacement, an added line is changed); `hide` is
 * imported ids; `restore` puts an imported line back, its edit and hiding
 * dropped; `remove` deletes added lines.
 */
export function saveTracks(input) {
  const add = Array.isArray(input?.add) ? input.add : [];
  const edit = Array.isArray(input?.edit) ? input.edit : [];
  const hide = (Array.isArray(input?.hide) ? input.hide : []).map(String);
  const restore = (Array.isArray(input?.restore) ? input.restore : []).map(String);
  const remove = (Array.isArray(input?.remove) ? input.remove : []).map(String);
  const count = add.length + edit.length + hide.length + restore.length + remove.length;
  if (count === 0) return { error: "nothing to save" };
  if (count > MAX_CHANGES) return { error: "too many changes at once" };
  const path = PATH();
  let body;
  try {
    body = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    body = {};
  }
  const next = {
    added: { ...(body.added && typeof body.added === "object" ? body.added : {}) },
    edited: { ...(body.edited && typeof body.edited === "object" ? body.edited : {}) },
    hidden: Array.isArray(body.hidden) ? [...body.hidden.map(String)] : [],
  };
  const ids = [];
  for (const item of add) {
    const points = cleanPoints(item?.points);
    if (!points) return { error: "a track needs 2 to 2000 points inside Great Britain" };
    const id = `T${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 36 ** 3).toString(36).toUpperCase()}`;
    const name = String(item?.name || "").trim().slice(0, 80);
    const only = cleanOnly(item?.only);
    next.added[id] = { points, ...(name ? { name } : {}), ...(only ? { only } : {}) };
    ids.push(id);
  }
  for (const item of edit) {
    const id = String(item?.id || "");
    const points = cleanPoints(item?.points);
    if (!id || !points) return { error: "an edit needs a line id and 2 to 2000 points inside Great Britain" };
    const keep = next.added[id] ?? next.edited[id] ?? {};
    const only = item?.only === null ? undefined : item?.only !== undefined ? cleanOnly(item.only) : keep.only;
    const merged = { ...keep, points, ...(only ? { only } : {}) };
    if (!only) delete merged.only;
    if (next.added[id]) next.added[id] = merged;
    else next.edited[id] = merged;
    ids.push(id);
  }
  for (const id of hide) if (!next.hidden.includes(id)) next.hidden.push(id);
  for (const id of restore) {
    next.hidden = next.hidden.filter((item) => item !== id);
    delete next.edited[id];
  }
  for (const id of remove) delete next.added[id];
  writeFile(path, next);
  const mirrors = String(process.env.TRACK_OVERRIDES_MIRROR_PATHS || "").split(",").map((item) => item.trim()).filter(Boolean);
  let mirrored = 0;
  for (const mirror of mirrors) {
    try {
      writeFile(mirror, next);
      mirrored += 1;
    } catch (error) {
      console.warn("track overrides mirror", mirror, error instanceof Error ? error.message : error);
    }
  }
  return { ok: true, ids, changes: count, mirrored };
}

let networkCache = { stamp: -1, size: -1, json: "" };

const r5n = (n) => Math.round(n * 1e6) / 1e6;

/**
 * Our whole rail geometry as the maps draw it: the imported lines with hand edits in (hidden lines
 * out, reshaped ones replaced, drawn ones added), as one compact JSON text kept until the file changes.
 * Each line is `[id, [lng, lat, lng, lat, …]]`.
 */
export function networkJson(baseLines) {
  const stamp = trackOverridesStamp();
  if (networkCache.stamp === stamp && networkCache.size === baseLines.length) return networkCache.json;
  const { added, edited, hidden } = readBody();
  const gone = new Set(hidden);
  const flat = (coords) => {
    const out = [];
    for (const [lng, lat] of coords) out.push(r5n(lng), r5n(lat));
    return out;
  };
  const lines = [];
  for (const line of baseLines) {
    const id = lineId(line);
    if (gone.has(id)) continue;
    const edit = edited[id];
    const coords = edit && Array.isArray(edit.points) && edit.points.length >= 2 ? toLonLat(edit.points) : line;
    lines.push([id, flat(coords)]);
  }
  for (const [id, item] of Object.entries(added)) {
    if (Array.isArray(item?.points) && item.points.length >= 2) lines.push([id, flat(toLonLat(item.points))]);
  }
  const json = JSON.stringify({ revision: stamp, lines });
  networkCache = { stamp, size: baseLines.length, json };
  return json;
}
