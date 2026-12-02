/**
 * RSRailRouter as a request: validate a body, load the graph the first time it is needed, route.
 *
 *   POST /api/rs-rail-route
 *   { "points": [[lat, lng], …],            2 to 30 stops
 *     "modes": ["soft" | "hard", …],        one per stop, soft when left out
 *     "reverse": [true | false, …],         one per stop: may a train reverse here? A soft stop may, and an exact
 *                                           one may not, when left out. Say true for a station or platform.
 *     "profile": "train" | "tram" | "metro" | "all",
 *     "filters": { "avoidHighspeed", "maxSpeed", "electrifiedOnly", "power": [...], "gauge" } }
 *
 * The graph is built from OpenStreetMap by `scripts/build-rs-rail-graph.js`. Map data © OpenStreetMap contributors (ODbL).
 */
import { existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRailGraphFile } from "./graph.js";
import { PROFILE_NAMES, readFilters } from "./profile.js";
import { MAX_WAYPOINTS, MIN_WAYPOINTS, RSRailRouter } from "./router.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ATTRIBUTION = "© OpenStreetMap contributors";

export const rsRailGraphPath = () => process.env.RS_RAIL_GRAPH_PATH || join(HERE, "../../data/rs-rail-graph.json.gz");

let loaded = null;

/** The router and its graph, read from the file the first time and again if the file is rebuilt. Null when there is no file. */
function rsRailLoaded() {
  const path = rsRailGraphPath();
  if (!existsSync(path)) return null;
  const stamp = statSync(path).mtimeMs;
  if (loaded && loaded.path === path && loaded.stamp === stamp) return loaded;
  const graph = loadRailGraphFile(path);
  loaded = { path, stamp, graph, router: new RSRailRouter(graph) };
  return loaded;
}

/** The graph RSRailRouter runs on. Null when it has not been built. */
export function rsRailGraph() {
  return rsRailLoaded()?.graph ?? null;
}

/** The router, or null when the graph is not built or cannot be read. */
export function rsRailRouter() {
  try {
    return rsRailLoaded()?.router ?? null;
  } catch {
    return null;
  }
}

/** Changes when the graph file is rebuilt. */
export function rsRailRouterStamp() {
  try {
    return rsRailLoaded()?.stamp ?? 0;
  } catch {
    return 0;
  }
}

/** What the graph is, for a status check. */
export function rsRailRouterStatus() {
  const graph = rsRailGraph();
  if (!graph) return { ready: false, reason: "The RSRailRouter graph has not been built. Run: npm run build-rs-rail-graph -- <great-britain.osm.pbf>" };
  return { ready: true, edges: graph.edgeCount, junctions: graph.junctionCount, source: graph.source, attribution: ATTRIBUTION };
}

/** A request body as `{ request }`, or `{ error }` when it is not one. */
export function parseRsRailRouteRequest(body) {
  const raw = body?.points;
  if (!Array.isArray(raw) || raw.length < MIN_WAYPOINTS || raw.length > MAX_WAYPOINTS) {
    return { error: `points must be ${MIN_WAYPOINTS} to ${MAX_WAYPOINTS} [lat, lng] pairs` };
  }
  const points = [];
  for (const pair of raw) {
    if (!Array.isArray(pair) || pair.length < 2) return { error: "each point must be a [lat, lng] pair" };
    const lat = Number(pair[0]);
    const lng = Number(pair[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return { error: "each point must be a [lat, lng] pair in range" };
    }
    points.push([lat, lng]);
  }

  let modes = points.map(() => "soft");
  if (body.modes !== undefined) {
    const given = Array.isArray(body.modes) ? body.modes.map((m) => String(m).toLowerCase()) : null;
    if (!given || given.length !== points.length || !given.every((m) => m === "soft" || m === "hard")) {
      return { error: "modes must be one of soft or hard for each point" };
    }
    modes = given;
  }

  let reverse;
  if (body.reverse !== undefined) {
    if (!Array.isArray(body.reverse) || body.reverse.length !== points.length || !body.reverse.every((r) => typeof r === "boolean")) {
      return { error: "reverse must be true or false for each point" };
    }
    reverse = body.reverse;
  }

  const profile = body.profile === undefined ? "train" : String(body.profile);
  if (!PROFILE_NAMES.includes(profile)) return { error: `profile must be one of ${PROFILE_NAMES.join(", ")}` };

  return { request: { points, modes, ...(reverse ? { reverse } : {}), profile, filters: readFilters(body.filters) } };
}

/** `{ status, body }` for a request body. */
export function rsRailRoute(body) {
  const parsed = parseRsRailRouteRequest(body);
  if (parsed.error) return { status: 400, body: { error: parsed.error } };

  let ready;
  try {
    ready = rsRailLoaded();
  } catch (error) {
    return { status: 503, body: { ready: false, error: `The RSRailRouter graph could not be read: ${error.message}` } };
  }
  if (!ready) return { status: 503, body: { ready: false, error: "The RSRailRouter graph has not been built" } };
  const { graph, router } = ready;

  const routed = router.route(parsed.request);
  if (routed.error) return { status: 404, body: { ready: true, error: routed.error } };
  return {
    status: 200,
    body: { ready: true, ...routed, attribution: ATTRIBUTION, graph: { osmTimestamp: graph.source.osmTimestamp ?? null, builtAt: graph.source.builtAt ?? null } },
  };
}
