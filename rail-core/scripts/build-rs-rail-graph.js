#!/usr/bin/env node
/**
 * Builds the OpenStreetMap rail graph RSRailRouter reads.
 *
 *   node scripts/build-rs-rail-graph.js <great-britain.osm.pbf> [output.json.gz]
 *
 * Needs the `osmium` command (OSMIUM_PATH names it if it is not on PATH). The default output is
 * data/rs-rail-graph.json.gz, or RS_RAIL_GRAPH_PATH. The map data is © OpenStreetMap contributors (ODbL).
 */
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildRailGraphFromPbf, writeRailGraph } from "../src/rs-rail-router/ingest.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const [pbf, outArg] = process.argv.slice(2);
if (!pbf) {
  console.error("usage: node scripts/build-rs-rail-graph.js <great-britain.osm.pbf> [output.json.gz]");
  process.exit(2);
}

const out = resolve(outArg || process.env.RS_RAIL_GRAPH_PATH || join(HERE, "../data/rs-rail-graph.json.gz"));
const started = Date.now();
const graph = await buildRailGraphFromPbf(resolve(pbf), { log: (message) => console.log(message) });
const bytes = await writeRailGraph(out, graph);
const { junctions, edges, points } = graph.counts;
console.log(
  `wrote ${out}: ${edges} edges, ${junctions} junctions, ${points} points, ${(bytes / 1e6).toFixed(1)} MB, ` +
    `${((Date.now() - started) / 1000).toFixed(1)} s (osm data ${graph.source.osmTimestamp ?? "date unknown"})`,
);
