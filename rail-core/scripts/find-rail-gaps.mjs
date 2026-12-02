#!/usr/bin/env node
/**
 * Lists every pair of consecutive stops, in one day's timetable, that RSRailRouter cannot connect.
 *
 *   node scripts/find-rail-gaps.mjs [--date 2026-11-30] [--out ./gaps] [--limit 0] [--cluster 2500]
 *
 * Each distinct pair of consecutive TIPLOCs on a passenger service (calls and passes) is routed the way the service
 * map routes a stop: on the graph in data/rs-rail-graph.json.gz (or RS_RAIL_GRAPH_PATH), with each stop soft, on the
 * nearest track that will do. A pair is broken when the router finds no way along the track, when there is no track
 * near a stop, or when the way is far longer than it should be. Broken pairs are grouped by place, so a single missing
 * link shows once, with the services it affects.
 *
 * Run it where the data is, for example on the server:
 *   cd /home/darwin/rail-core-dev && sudo -u darwin node --env-file=.env scripts/find-rail-gaps.mjs --date 2026-11-30
 *
 * Writes <out>.csv (every broken pair) and <out>.json (the groups), and prints the biggest groups.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { overridesForSite } from "../src/marker-overrides.js";
import { requestFor } from "../src/rs-rail-router/path.js";
import { rsRailGraphPath, rsRailRouter } from "../src/rs-rail-router/rs-rail-route.js";

const here = dirname(fileURLToPath(import.meta.url));

function arg(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 && process.argv[at + 1] !== undefined ? process.argv[at + 1] : fallback;
}

const date = arg("date", new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date()));
const dataDir = process.env.DATA_DIR || join(here, "../data");
const out = resolve(arg("out", `./rail-gaps-${date}`));
const limit = Number(arg("limit", 0)) || 0;
const clusterM = Number(arg("cluster", 2500)) || 2500;

const dayFile = join(dataDir, `day-${date}.sqlite`);
const catalogFile = join(dataDir, "catalog.sqlite");
for (const file of [dayFile, catalogFile]) {
  if (!existsSync(file)) {
    console.error(`missing ${file}`);
    process.exit(1);
  }
}

// --- the timetable
const day = new DatabaseSync(dayFile, { readOnly: true });
const catalog = new DatabaseSync(catalogFile, { readOnly: true });
const rows = day
  .prepare(
    `SELECT c.rid AS rid, c.tiploc AS tiploc, c.seq AS seq
       FROM calls c JOIN services s ON s.rid = c.rid
      WHERE s.cancelled = 0 AND s.service_type = 'passenger'
      ORDER BY c.rid, c.seq`,
  )
  .all();

const pairs = new Map();
let previous = null;
let services = 0;
for (const row of rows) {
  if (previous && previous.rid === row.rid && previous.tiploc !== row.tiploc) {
    const key = `${previous.tiploc}>${row.tiploc}`;
    pairs.set(key, (pairs.get(key) || 0) + 1);
  }
  if (!previous || previous.rid !== row.rid) services++;
  previous = row;
}

// --- where each TIPLOC is, with the hand-moved markers applied, and what it is called
const place = new Map();
for (const row of catalog.prepare("SELECT tiploc, lat, lon FROM tiploc_geo").all()) place.set(row.tiploc, [row.lat, row.lon]);
for (const [tiploc, at] of Object.entries(overridesForSite())) place.set(tiploc, at);
const names = new Map();
for (const row of catalog.prepare("SELECT tiploc, name FROM tiploc WHERE name IS NOT NULL").all()) names.set(row.tiploc, row.name);
for (const row of catalog.prepare("SELECT tiploc, name FROM corpus WHERE name IS NOT NULL").all()) if (!names.has(row.tiploc)) names.set(row.tiploc, row.name);
const label = (tiploc) => `${tiploc}${names.has(tiploc) ? ` ${names.get(tiploc)}` : ""}`;

// --- the router, as the service map has it
const router = rsRailRouter();
if (!router) {
  console.error(`RSRailRouter has no graph: build ${rsRailGraphPath()} or set RS_RAIL_GRAPH_PATH`);
  process.exit(1);
}
console.log(`${date}: ${services} services, ${pairs.size} distinct stop pairs; graph ${rsRailGraphPath()}`);

const metres = (a, b) => {
  const dy = (b[0] - a[0]) * 111_320;
  const dx = (b[1] - a[1]) * 111_320 * Math.cos(((a[0] + b[0]) / 2) * (Math.PI / 180));
  return Math.hypot(dx, dy);
};
/** The most a leg may run on the track before it counts as a detour. */
const allowance = (direct) => (direct < 1000 ? direct * 1.8 + 300 : direct * 2.4 + 1000);

/** One pair of stops: both soft, so each goes on the nearest track that will do. */
function route(a, b) {
  const answer = router.route(requestFor([[a[0], a[1], { flex: true }], [b[0], b[1], { flex: true }]]));
  if (answer.error) {
    // "No track within 300 m of stop 2" is a position off the network; "No route between ..." is a break in it.
    return { ok: false, problem: /within/.test(answer.error) ? "no track near a stop" : "no way along the track", error: answer.error };
  }
  return { ok: true, along: answer.distanceM };
}

// --- route every pair
const broken = [];
let skipped = 0;
let checked = 0;
const list = [...pairs.entries()].sort((a, b) => b[1] - a[1]);
for (const [key, count] of limit ? list.slice(0, limit) : list) {
  const [from, to] = key.split(">");
  const a = place.get(from);
  const b = place.get(to);
  if (!a || !b) {
    skipped++;
    continue;
  }
  const direct = metres(a, b);
  if (direct < 30) continue;
  checked++;
  const result = route(a, b);
  if (result.ok && result.along <= allowance(direct)) continue;
  const back = route(b, a);
  broken.push({
    from,
    to,
    services: count,
    direct: Math.round(direct),
    along: result.ok ? Math.round(result.along) : null,
    ratio: result.ok ? Math.round((result.along / direct) * 10) / 10 : null,
    problem: result.ok ? "detour" : result.problem,
    reverseWorks: back.ok && back.along <= allowance(direct),
    mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
  });
  if (checked % 2000 === 0) process.stdout.write(`  ${checked} pairs checked, ${broken.length} broken\r`);
}
console.log(`${checked} pairs checked, ${broken.length} broken, ${skipped} skipped for a missing position`);

// --- group the broken pairs by place
const groups = [];
for (const pair of broken.sort((x, y) => y.services - x.services)) {
  let home = null;
  let best = clusterM;
  for (const group of groups) {
    const d = metres(group.centre, pair.mid);
    if (d < best) {
      best = d;
      home = group;
    }
  }
  if (!home) {
    home = { centre: pair.mid, pairs: [], services: 0 };
    groups.push(home);
  }
  home.pairs.push(pair);
  home.services += pair.services;
}
groups.sort((x, y) => y.services - x.services);

mkdirSync(dirname(out), { recursive: true });
const csv = ["from,from_name,to,to_name,services,direct_m,track_m,ratio,problem,reverse_works,mid_lat,mid_lng"];
const q = (text) => `"${String(text ?? "").replace(/"/g, '""')}"`;
for (const pair of broken) {
  csv.push([pair.from, q(names.get(pair.from)), pair.to, q(names.get(pair.to)), pair.services, pair.direct, pair.along ?? "", pair.ratio ?? "", pair.problem, pair.reverseWorks, pair.mid[0].toFixed(5), pair.mid[1].toFixed(5)].join(","));
}
writeFileSync(`${out}.csv`, `${csv.join("\n")}\n`);
writeFileSync(
  `${out}.json`,
  JSON.stringify(
    groups.map((group) => ({
      centre: group.centre.map((n) => Math.round(n * 1e5) / 1e5),
      services: group.services,
      pairs: group.pairs.map((p) => ({ from: label(p.from), to: label(p.to), services: p.services, directM: p.direct, trackM: p.along, ratio: p.ratio, problem: p.problem, reverseWorks: p.reverseWorks })),
    })),
    null,
    1,
  ),
);

console.log(`\n${groups.length} places where the network breaks, biggest first (services affected):`);
for (const [i, group] of groups.slice(0, 40).entries()) {
  const worst = group.pairs[0];
  console.log(
    `${String(i + 1).padStart(3)}. ${String(group.services).padStart(5)} services  ${group.pairs.length} pair${group.pairs.length === 1 ? "" : "s"}  near ${group.centre.map((n) => n.toFixed(4)).join(", ")}`,
  );
  for (const pair of group.pairs.slice(0, 3)) {
    const how = pair.along === null ? pair.problem : `${pair.along} m of track for ${pair.direct} m`;
    console.log(`        ${label(pair.from)}  ->  ${label(pair.to)}: ${how}${pair.reverseWorks ? " (the other way works)" : ""}`);
  }
}
console.log(`\nAll ${broken.length} broken pairs: ${out}.csv   Groups: ${out}.json`);
