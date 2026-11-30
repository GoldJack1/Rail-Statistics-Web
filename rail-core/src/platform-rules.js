/**
 * Manual map tweaks, read from disk so a VPS edit applies without a site deploy
 * and without restarting the query process.
 *
 * config/platform-rules.json chooses the platform a service is routed through.
 * config/platform-fixes.json places a platform number on a measured rail.
 * PLATFORM_RULES_PATH and PLATFORM_FIXES_PATH override those locations.
 */
import { copyFileSync, existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = process.env.PLATFORM_RULES_PATH || join(HERE, "../config/platform-rules.json");
const FIXES_PATH = process.env.PLATFORM_FIXES_PATH || join(HERE, "../config/platform-fixes.json");

const cache = new Map();

function readJson(path) {
  const stamp = statSync(path).mtimeMs;
  const hit = cache.get(path);
  if (hit && hit.stamp === stamp) return hit.body;
  const body = JSON.parse(readFileSync(path, "utf8"));
  cache.set(path, { stamp, body });
  return body;
}

/** `{ rules }` from the rules file, or null when the file is missing or unreadable. */
export function readPlatformRules() {
  try {
    const body = readJson(RULES_PATH);
    return Array.isArray(body?.rules) ? body : null;
  } catch {
    return null;
  }
}

function readPlatformFixes() {
  try {
    const body = readJson(FIXES_PATH);
    return {
      stands: Array.isArray(body?.stands) ? body.stands : [],
      stations: Array.isArray(body?.stations) ? body.stations : [],
    };
  } catch {
    return { stands: [], stations: [] };
  }
}

function refOf(value) {
  return String(value || "").trim().toUpperCase();
}

function metres(aLat, aLng, bLat, bLng) {
  const lat = ((aLat + bLat) / 2) * (Math.PI / 180);
  const dy = (bLat - aLat) * 111_320;
  const dx = (bLng - aLng) * 111_320 * Math.cos(lat);
  return Math.hypot(dx, dy);
}

function standAt(fix) {
  const lat = Number(fix.lat);
  const lng = Number(fix.lng);
  return {
    lat,
    lng,
    ends: [[lat, lng], [lat, lng]],
    stand: [lat, lng],
  };
}

function withinStation(request, near, withinM) {
  if (!Array.isArray(near) || near.length < 2) return false;
  const within = Number(withinM) > 0 ? Number(withinM) : 500;
  return metres(request.lat, request.lng, Number(near[0]), Number(near[1])) <= within;
}

/**
 * A stand replaces the quai position for that platform number at a nearby
 * station. `withinM` defaults to 500. The request platform `*` writes
 * `id~ref`. A station block can drop quai's old numbers and send a booking
 * such as 4 to another platform's measured rail.
 */
export function applyPlatformFixes(coords, requests) {
  const { stands, stations } = readPlatformFixes();
  if (!coords) return coords;
  for (const fix of stands) {
    const ref = refOf(fix.ref);
    if (!ref || !Number.isFinite(Number(fix.lat)) || !Number.isFinite(Number(fix.lng))) continue;
    for (const request of requests) {
      if (!withinStation(request, fix.near, fix.withinM)) continue;
      const asked = refOf(request.platform);
      if (asked !== "*" && asked !== ref) continue;
      const place = standAt(fix);
      if (asked === "*") coords[`${request.id}~${ref}`] = place;
      else coords[request.id] = place;
    }
  }
  for (const station of stations) {
    const drop = new Set((station.drop || []).map(refOf));
    const alias = new Map(Object.entries(station.alias || {}).map(([from, to]) => [refOf(from), refOf(to)]));
    const placed = new Map();
    for (const stand of station.stands || []) {
      const ref = refOf(stand.ref);
      if (!ref || !Number.isFinite(Number(stand.lat)) || !Number.isFinite(Number(stand.lng))) continue;
      placed.set(ref, standAt(stand));
    }
    for (const request of requests) {
      if (!withinStation(request, station.near, station.withinM)) continue;
      const asked = refOf(request.platform);
      if (asked === "*") {
        for (const key of Object.keys(coords)) {
          const prefix = `${request.id}~`;
          if (key.startsWith(prefix) && drop.has(key.slice(prefix.length))) delete coords[key];
        }
        for (const [ref, place] of placed) coords[`${request.id}~${ref}`] = place;
        continue;
      }
      const ref = alias.get(asked) || asked;
      const place = placed.get(ref);
      if (place && (placed.has(asked) || alias.has(asked))) coords[request.id] = place;
    }
  }
  return coords;
}

function writeFixesFile(path, body) {
  if (existsSync(path)) copyFileSync(path, `${path}.bak`);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(body, null, 2)}\n`);
  renameSync(tmp, path);
}

/**
 * Admin save from the station platform editor. `stands` are `{ ref, lat, lng }`
 * placed at the station `near` [lat, lng]. A one-off stand for the same
 * platform within `withinM` of that station is replaced, others are kept, and
 * the `stations` blocks are left as they are. `remove` lists refs to delete.
 * The file is copied to `.bak` first and replaced in one rename. Each path in
 * PLATFORM_FIXES_MIRROR_PATHS (comma separated) gets the same file.
 */
export function savePlatformFixes(input) {
  const near = Array.isArray(input?.near) ? input.near.map(Number) : [];
  if (near.length < 2 || !near.every(Number.isFinite)) return { error: "near must be [lat, lng]" };
  const withinM = Number(input?.withinM) > 0 ? Math.min(Number(input.withinM), 1000) : 500;
  const stands = Array.isArray(input?.stands) ? input.stands : [];
  const remove = new Set((Array.isArray(input?.remove) ? input.remove : []).map(refOf).filter(Boolean));
  if (stands.length + remove.size === 0) return { error: "nothing to save" };
  if (stands.length > 60) return { error: "too many platforms" };
  const placed = [];
  for (const stand of stands) {
    const ref = refOf(stand?.ref);
    const lat = Number(stand?.lat);
    const lng = Number(stand?.lng);
    if (!ref || ref.length > 6 || ref === "*" || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return { error: "each platform needs a ref, lat and lng" };
    }
    if (metres(lat, lng, near[0], near[1]) > 1500) return { error: `platform ${ref} is too far from the station` };
    const was = refOf(stand?.was);
    placed.push({ ref, was: was && was !== ref ? was : "", lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
  }
  const renamed = placed.filter((stand) => stand.was).map((stand) => stand.was);
  const touched = new Set([...placed.map((stand) => stand.ref), ...placed.map((stand) => stand.was).filter(Boolean), ...remove]);
  let body;
  try {
    body = JSON.parse(readFileSync(FIXES_PATH, "utf8"));
  } catch {
    body = {};
  }
  const kept = (Array.isArray(body.stands) ? body.stands : []).filter((fix) => {
    if (!touched.has(refOf(fix.ref))) return true;
    return !(Array.isArray(fix.near) && metres(near[0], near[1], Number(fix.near[0]), Number(fix.near[1])) <= 1000);
  });
  const next = {
    ...body,
    stands: [
      ...kept,
      ...placed.map((stand) => ({ ref: stand.ref, near: [Number(near[0].toFixed(5)), Number(near[1].toFixed(5))], withinM, lat: stand.lat, lng: stand.lng })),
    ],
  };
  if (!Array.isArray(next.stations)) next.stations = [];
  const placedRefs = new Set(placed.map((stand) => stand.ref));
  for (const block of next.stations) {
    // A number put back on the map is no longer dropped.
    if (block.stands?.length || !Array.isArray(block.drop) || !Array.isArray(block.near)) continue;
    if (metres(near[0], near[1], Number(block.near[0]), Number(block.near[1])) > 300) continue;
    block.drop = block.drop.filter((ref) => !placedRefs.has(refOf(ref)));
  }
  if (renamed.length) {
    // A renamed platform's old number is dropped from this station's list, in a block of its own.
    const stationBlock = next.stations.find(
      (block) => !block.stands?.length && Array.isArray(block.near) && metres(near[0], near[1], Number(block.near[0]), Number(block.near[1])) <= 300,
    );
    if (stationBlock) {
      stationBlock.drop = [...new Set([...(stationBlock.drop || []).map(refOf), ...renamed])];
    } else {
      next.stations = [...next.stations, { near: [Number(near[0].toFixed(5)), Number(near[1].toFixed(5))], withinM: withinM, drop: renamed, stands: [] }];
    }
  }
  writeFixesFile(FIXES_PATH, next);
  const mirrors = String(process.env.PLATFORM_FIXES_MIRROR_PATHS || "").split(",").map((item) => item.trim()).filter(Boolean);
  const mirrored = [];
  for (const path of mirrors) {
    try {
      writeFixesFile(path, next);
      mirrored.push(path);
    } catch (error) {
      console.warn("platform fixes mirror", path, error instanceof Error ? error.message : error);
    }
  }
  return { ok: true, saved: placed.length, removed: remove.size, mirrored: mirrored.length };
}
