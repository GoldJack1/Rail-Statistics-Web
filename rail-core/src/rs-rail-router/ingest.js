/**
 * Builds the RSRailRouter graph from OpenStreetMap: railway ways in, one compact graph file out.
 *
 *   pbf  --osmium tags-filter-->  rail ways  --osmium cat (OPL text)-->  parse  -->  graph  -->  file
 *
 * A way becomes one or more edges. An edge runs between two junctions, where a junction is any node
 * that two ways share, a way's own ends, or a node a loop passes twice. Ways meet only at nodes they
 * share, as in OpenStreetMap itself, so no geometry is guessed or snapped here.
 *
 * The file is columnar JSON, gzipped. See `loadRailGraphFile` in graph.js for the reader.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { gzipSync } from "node:zlib";
import { GRAPH_FORMAT, GRAPH_VERSION } from "./graph-format.js";
import { RailGraph } from "./graph.js";
import { joinLooseEnds } from "./join.js";
import { computeSides } from "./sides.js";
import { classifyWay, RAILWAY_VALUES } from "./way-attributes.js";

export { GRAPH_FORMAT, GRAPH_VERSION };

/** OPL writes awkward characters as %hex%. */
export function decodeOpl(text) {
  return text.replace(/%([0-9a-fA-F]+)%/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

/** The tags of an OPL `T` field: `key=value,key=value`, each part encoded. */
export function parseOplTags(field) {
  const tags = {};
  if (!field) return tags;
  for (const part of field.split(",")) {
    const at = part.indexOf("=");
    if (at < 1) continue;
    tags[decodeOpl(part.slice(0, at))] = decodeOpl(part.slice(at + 1));
  }
  return tags;
}

/**
 * One OPL line as `{ type: "n", id, lat, lng }` or `{ type: "w", id, tags, refs }`. Anything else, such as a
 * relation, gives null. Nodes skip their tags: none of them matter here.
 */
export function parseOplLine(line) {
  const first = line.charCodeAt(0);
  const isNode = first === 110; // n
  const isWay = first === 119; // w
  if (!isNode && !isWay) return null;
  const parts = line.split(" ");
  const id = Number(parts[0].slice(1));
  if (isNode) {
    let lat = NaN;
    let lng = NaN;
    for (let i = 1; i < parts.length; i++) {
      const field = parts[i];
      if (field.charCodeAt(0) === 120) lng = Number(field.slice(1)); // x
      else if (field.charCodeAt(0) === 121) lat = Number(field.slice(1)); // y
    }
    return Number.isFinite(lat) && Number.isFinite(lng) ? { type: "n", id, lat, lng } : null;
  }
  let tags = {};
  let refs = [];
  for (let i = 1; i < parts.length; i++) {
    const field = parts[i];
    const code = field.charCodeAt(0);
    if (code === 84) tags = parseOplTags(field.slice(1)); // T
    else if (code === 78) refs = field.slice(1).split(",").map((ref) => Number(ref.slice(1))); // N
  }
  return { type: "w", id, tags, refs };
}

const r6 = (n) => Math.round(n * 1e6) / 1e6;

/**
 * The graph for some ways. `coord(id)` gives `[lat, lng]` for a node id, or undefined when it is not known.
 * Returns the columnar graph, ready for `writeRailGraph`.
 */
export function buildRailGraph(ways, nodeCoord, source = {}) {
  const usable = [];
  for (const way of ways) {
    const attributes = classifyWay(way.tags);
    if (!attributes) continue;
    const refs = way.refs.filter((id) => nodeCoord(id));
    if (refs.length < 2) continue;
    usable.push({ way, attributes, refs });
  }
  // Track ends that stop just short of another track are joined to it, as the mapping meant.
  const { coord, joined } = joinLooseEnds(usable, nodeCoord);

  // How many times each node is used, counting a loop that visits a node twice as twice.
  const uses = new Map();
  for (const { refs } of usable) for (const id of refs) uses.set(id, (uses.get(id) ?? 0) + 1);

  const junctionIds = new Map();
  const junction = (id) => {
    let at = junctionIds.get(id);
    if (at === undefined) {
      at = junctionIds.size;
      junctionIds.set(id, at);
    }
    return at;
  };

  const edges = { a: [], b: [], way: [], kind: [], speed: [], flags: [], usage: [], elec: [], volt: [], freq: [], gauge: [], geomStart: [0] };
  const geom = { lat: [], lng: [] };

  const pushEdge = (way, attributes, fromId, toId, points) => {
    edges.a.push(junction(fromId));
    edges.b.push(junction(toId));
    edges.way.push(way.id);
    edges.kind.push(attributes.kind);
    edges.speed.push(attributes.speed);
    edges.flags.push(attributes.flags);
    edges.usage.push(attributes.usage);
    edges.elec.push(attributes.elec);
    edges.volt.push(attributes.volt);
    edges.freq.push(attributes.freq);
    edges.gauge.push(attributes.gauge);
    for (const [lat, lng] of points) {
      geom.lat.push(lat);
      geom.lng.push(lng);
    }
    edges.geomStart.push(geom.lat.length);
  };

  for (const { way, attributes, refs } of usable) {
    const pointOf = (id) => {
      const [lat, lng] = coord(id);
      return [r6(lat), r6(lng)];
    };
    let startAt = 0;
    let points = [pointOf(refs[0])];
    for (let i = 1; i < refs.length; i++) {
      const point = pointOf(refs[i]);
      const last = points[points.length - 1];
      const repeated = point[0] === last[0] && point[1] === last[1];
      const atJunction = i === refs.length - 1 || (uses.get(refs[i]) ?? 0) > 1;
      // A repeated point inside an edge adds nothing. At a junction it is kept, so two nodes
      // that sit on one spot stay joined by a zero-length edge.
      if (!repeated || atJunction) points.push(point);
      if (atJunction) {
        if (points.length >= 2) pushEdge(way, attributes, refs[startAt], refs[i], points);
        startAt = i;
        points = [point];
      }
    }
  }

  return {
    format: GRAPH_FORMAT,
    version: GRAPH_VERSION,
    source: { ...source, joinedEnds: joined, builtAt: new Date().toISOString() },
    counts: { junctions: junctionIds.size, edges: edges.a.length, points: geom.lat.length },
    edges,
    geom,
  };
}

/**
 * The graph with each edge's running side added: how much of it, in each direction, is on the right-hand track of
 * a pair. Trains run on the left in Great Britain (not on the continent), so the router avoids that there. This reads the whole graph, so it is done once, here.
 */
export function addSides(data) {
  const { forward, backward } = computeSides(new RailGraph(data));
  data.edges.sideFwd = forward;
  data.edges.sideBwd = backward;
  return data;
}

/** Reads rail ways and the nodes they use from an OPL stream. */
export async function readOpl(input) {
  const nodeIndex = new Map();
  const lat = [];
  const lng = [];
  const ways = [];
  // Extracts of neighbouring regions overlap at their edges, so a way can come twice. It is kept once.
  const seenWays = new Set();
  const lines = createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    const row = parseOplLine(line);
    if (!row) continue;
    if (row.type === "n") {
      nodeIndex.set(row.id, lat.length);
      lat.push(row.lat);
      lng.push(row.lng);
    } else if (!seenWays.has(row.id)) {
      seenWays.add(row.id);
      ways.push(row);
    }
  }
  const coord = (id) => {
    const at = nodeIndex.get(id);
    return at === undefined ? undefined : [lat[at], lng[at]];
  };
  return { ways, coord, nodeCount: lat.length };
}

/** The graph from a PBF file. Needs the `osmium` command. */
export async function buildRailGraphFromPbf(pbfPaths, { osmium = process.env.OSMIUM_PATH || "osmium", log = () => {} } = {}) {
  const files = Array.isArray(pbfPaths) ? pbfPaths : [pbfPaths];
  const work = mkdtempSync(join(tmpdir(), "rs-rail-"));
  try {
    // Each extract is cut down to its railway ways (with their nodes) first, so the join below is small.
    const filtered = files.map((file, i) => {
      const out = join(work, `rail-${i}.osm.pbf`);
      log(`filtering railway ways from ${file}`);
      const filter = spawnSync(
        osmium,
        ["tags-filter", file, ...RAILWAY_VALUES.map((value) => `w/railway=${value}`), "-o", out, "--overwrite"],
        { encoding: "utf8" },
      );
      if (filter.status !== 0) throw new Error(`osmium tags-filter failed: ${filter.stderr || filter.error?.message}`);
      return out;
    });

    const header = spawnSync(osmium, ["fileinfo", "-g", "header.option.osmosis_replication_timestamp", files[0]], { encoding: "utf8" });
    const osmTimestamp = header.status === 0 ? header.stdout.trim() || null : null;

    log("reading ways and nodes");
    const child = spawn(osmium, ["cat", "-f", "opl,add_metadata=false", ...filtered, "-o", "-"], { stdio: ["ignore", "pipe", "inherit"] });
    const exited = new Promise((resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`osmium cat exited with ${code}`))));
    });
    const { ways, coord, nodeCount } = await readOpl(child.stdout);
    await exited;
    log(`${ways.length} ways, ${nodeCount} nodes`);

    log("building the graph");
    const data = buildRailGraph(ways, coord, { file: files.map((file) => file.split("/").pop()).join(", "), osmTimestamp });
    log("working out which side each track runs on");
    return addSides(data);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export async function writeRailGraph(file, graph) {
  await mkdir(dirname(file), { recursive: true });
  const body = gzipSync(Buffer.from(JSON.stringify(graph)), { level: 6 });
  await writeFile(file, body);
  return body.length;
}
