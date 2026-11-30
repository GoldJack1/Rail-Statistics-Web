/**
 * Hand-edited map points, kept apart from the imported TIPLOC list.
 *
 * import-tiploc-geo.js empties and refills catalog.tiploc_geo, so nothing edited
 * by hand may live in that table. config/marker-overrides.json is never written
 * by an import: a point there replaces the imported position for that TIPLOC
 * (or places a TIPLOC the import has none for), and a point with `custom: true`
 * is a signal or other marker that no feed has. It is read on each request,
 * as platform-fixes.json is, so a save applies without a restart.
 *
 * MARKER_OVERRIDES_PATH overrides the location. MARKER_OVERRIDES_MIRROR_PATHS
 * (comma separated) gets a copy of each save.
 */
import { copyFileSync, existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { osgbToWgs84, wgs84ToOsgb } from "./osgb.js";
import { readGate } from "./gate-crossing.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PATH = () => process.env.MARKER_OVERRIDES_PATH || join(HERE, "../config/marker-overrides.json");
const KINDS = new Set(["station", "junction", "signal", "other"]);
const ID = /^[A-Z0-9]{2,12}$/;

let cache = { path: "", stamp: -1, body: { points: {} } };

function readBody() {
  const path = PATH();
  try {
    const stamp = statSync(path).mtimeMs;
    if (cache.path === path && cache.stamp === stamp) return cache.body;
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    const body = { points: parsed && typeof parsed.points === "object" && parsed.points ? parsed.points : {} };
    cache = { path, stamp, body };
    return body;
  } catch {
    return { points: {} };
  }
}

/** The override for a TIPLOC as National Grid metres, or null. Custom points are not TIPLOCs. */
export function overrideGrid(tiploc) {
  const point = readBody().points[String(tiploc || "").toUpperCase()];
  if (!point || point.custom) return null;
  return wgs84ToOsgb(point.lat, point.lng);
}

/** `{ ID: [lat, lng] }` for every override that stands in for a TIPLOC. */
export function overridesForSite() {
  const out = {};
  for (const [id, point] of Object.entries(readBody().points)) {
    if (point.custom) continue;
    if (Number.isFinite(point.lat) && Number.isFinite(point.lng)) out[id] = [point.lat, point.lng];
  }
  return out;
}

/**
 * Waypoints a train through a TIPLOC must run through, as `[lat, lng]`: the crossovers it takes there.
 * Between 1 and 8 points inside Great Britain, or null.
 */
export function readVia(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) return null;
  const points = [];
  for (const point of value) {
    const lat = Number(point?.[0]);
    const lng = Number(point?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !wgs84ToOsgb(lat, lng)) return null;
    points.push([Number(lat.toFixed(6)), Number(lng.toFixed(6))]);
  }
  return points;
}

/** `{ TIPLOC: [[lat, lng], …] }` for every override that sends trains through points. */
export function viasForRoute() {
  const { points } = readBody();
  const vias = {};
  for (const [id, point] of Object.entries(points)) {
    if (point.custom) continue;
    const via = readVia(point.via);
    if (via) vias[id] = via;
  }
  return vias;
}

/** `{ TIPLOC: gate }` for every override with a line across the tracks, and a stamp that changes when the file does. */
export function gatesForRoute() {
  const { points } = readBody();
  const gates = {};
  for (const [id, point] of Object.entries(points)) {
    if (point.custom) continue;
    const gate = readGate(point.gate);
    if (gate) gates[id] = gate;
  }
  return { gates, revision: cache.stamp };
}

/**
 * What an imported TIPLOC is. Only a CRS makes a station. The rest are told apart by
 * name: "Doncaster Sig D108" is a signal, "Kennington Junction" or "X Jn" a junction,
 * and sidings, depots and loops are "other".
 */
export function kindOf(crs, name = "") {
  if (crs && String(crs).trim()) return "station";
  const text = String(name || "");
  if (/\bsig(nal)?s?\b/i.test(text)) return "signal";
  if (/\b(jn|jcn|jct|junction)\b/i.test(text)) return "junction";
  return "other";
}

/**
 * Markers inside a box: the imported list with overrides laid over it, and the
 * custom points. `limit` stops a country-wide box returning everything.
 */
export function listMarkers(catalog, { west, south, east, north, limit = 3000 }) {
  const { points } = readBody();
  const markers = new Map();
  if (catalog) {
    try {
      const rows = catalog
        .prepare(
          `SELECT g.tiploc AS id, g.lat AS lat, g.lon AS lng, t.name AS name, t.crs AS crs
           FROM tiploc_geo g LEFT JOIN tiploc t ON t.tiploc = g.tiploc
           WHERE g.lat BETWEEN ? AND ? AND g.lon BETWEEN ? AND ? LIMIT ?`,
        )
        .all(south, north, west, east, limit);
      for (const row of rows) {
        markers.set(row.id, {
          id: row.id,
          lat: row.lat,
          lng: row.lng,
          name: row.name || "",
          kind: kindOf(row.crs, row.name),
          source: "imported",
        });
      }
    } catch {
      /* The import has not run: only hand-placed points show. */
    }
  }
  for (const [id, point] of Object.entries(points)) {
    const inside = point.lat >= south && point.lat <= north && point.lng >= west && point.lng <= east;
    const imported = markers.get(id);
    if (imported && !point.custom) {
      markers.set(id, {
        ...imported,
        lat: point.lat,
        lng: point.lng,
        name: point.name || imported.name,
        kind: point.kind || imported.kind,
        source: "override",
        ...(readGate(point.gate) ? { gate: readGate(point.gate) } : {}),
        ...(readVia(point.via) ? { via: readVia(point.via) } : {}),
        importedLat: imported.lat,
        importedLng: imported.lng,
      });
    } else if (inside) {
      markers.set(id, {
        id,
        lat: point.lat,
        lng: point.lng,
        name: point.name || "",
        kind: point.kind || "other",
        source: point.custom ? "custom" : "override",
        ...(readGate(point.gate) ? { gate: readGate(point.gate) } : {}),
        ...(readVia(point.via) ? { via: readVia(point.via) } : {}),
      });
    }
  }
  return [...markers.values()];
}

function writeFile(path, body) {
  if (existsSync(path)) copyFileSync(path, `${path}.bak`);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(body, null, 2)}\n`);
  renameSync(tmp, path);
}

function cleanId(raw) {
  return String(raw || "").trim().toUpperCase();
}

/**
 * Admin save. `points` are `{ id, lat, lng, name?, kind?, custom? }`: an `id` that is a TIPLOC
 * overrides or places it, and `custom: true` with no `id` makes a new custom point.
 * `remove` is ids to delete: an override goes back to the imported position, a custom point goes.
 */
export function saveMarkers(input) {
  const points = Array.isArray(input?.points) ? input.points : [];
  const remove = (Array.isArray(input?.remove) ? input.remove : []).map(cleanId).filter(Boolean);
  if (points.length + remove.length === 0) return { error: "nothing to save" };
  if (points.length > 200) return { error: "too many points" };
  const path = PATH();
  let body;
  try {
    body = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    body = {};
  }
  const next = { ...body, points: { ...(body.points && typeof body.points === "object" ? body.points : {}) } };
  const saved = [];
  for (const raw of points) {
    const lat = Number(raw?.lat);
    const lng = Number(raw?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !wgs84ToOsgb(lat, lng)) {
      return { error: "each point needs a lat and lng inside Great Britain" };
    }
    const kind = KINDS.has(raw?.kind) ? raw.kind : undefined;
    const name = String(raw?.name || "").trim().slice(0, 80);
    let id = cleanId(raw?.id);
    const custom = Boolean(raw?.custom);
    if (!id) {
      if (!custom) return { error: "a point needs an id or custom: true" };
      id = `CP${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 36 ** 2).toString(36).toUpperCase()}`.slice(0, 12);
    }
    if (!ID.test(id)) return { error: `${id} is not a valid id` };
    const existing = next.points[id];
    const entry = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    if (name) entry.name = name;
    else if (existing?.name) entry.name = existing.name;
    const keptKind = kind || existing?.kind;
    if (keptKind) entry.kind = keptKind;
    if (custom || existing?.custom) entry.custom = true;
    if (raw?.gate === null) {
      /* A null gate clears the line. */
    } else if (raw?.gate !== undefined) {
      const gate = readGate(raw.gate);
      if (!gate) return { error: "a line across the tracks needs 2 to 20 points and to be 5 to 1500 m long" };
      entry.gate = gate.map(([gLat, gLng]) => [Number(gLat.toFixed(6)), Number(gLng.toFixed(6))]);
    } else if (existing?.gate) {
      entry.gate = existing.gate;
    }
    if (raw?.via === null) {
      /* A null via clears the waypoints. */
    } else if (raw?.via !== undefined) {
      const via = readVia(raw.via);
      if (!via) return { error: "route-through points need 1 to 8 points inside Great Britain" };
      entry.via = via;
    } else if (existing?.via) {
      entry.via = existing.via;
    }
    next.points[id] = entry;
    saved.push(id);
  }
  for (const id of remove) delete next.points[id];
  writeFile(path, next);
  const mirrors = String(process.env.MARKER_OVERRIDES_MIRROR_PATHS || "").split(",").map((item) => item.trim()).filter(Boolean);
  let mirrored = 0;
  for (const mirror of mirrors) {
    try {
      writeFile(mirror, next);
      mirrored += 1;
    } catch (error) {
      console.warn("marker overrides mirror", mirror, error instanceof Error ? error.message : error);
    }
  }
  return { ok: true, saved: saved.length, ids: saved, removed: remove.length, mirrored };
}

export { osgbToWgs84 };
