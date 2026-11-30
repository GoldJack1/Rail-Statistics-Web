/**
 * The imported rail lines: every running line in Great Britain and Northern Ireland from OpenStreetMap,
 * as `[[lng, lat], …]`, read once. See new-site/scripts/fetch-gb-rail-graph.mjs for how the file is made.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export function passengerRailFile() {
  const fromEnv = String(process.env.PASSENGER_RAIL_JSON || "").trim();
  const dataDir = process.env.DATA_DIR || join(here, "../data");
  const candidates = [
    fromEnv,
    join(dataDir, "gb-passenger-rail.json"),
    join(here, "../../new-site/public/data/gb-passenger-rail.json"),
  ].filter(Boolean);
  return candidates.find((file) => existsSync(file)) || null;
}

let lines = null;

/** The imported lines, read once. Empty when there is no file. */
export function importedRailLines() {
  if (lines) return lines;
  const file = passengerRailFile();
  if (!file) return [];
  const body = JSON.parse(readFileSync(file, "utf8"));
  lines = (body.lines || [])
    .filter((line) => Array.isArray(line) && line.length >= 2)
    .map((line) => line.filter((pair) => Array.isArray(pair) && Number.isFinite(Number(pair[0])) && Number.isFinite(Number(pair[1]))).map((pair) => [Number(pair[0]), Number(pair[1])]))
    .filter((line) => line.length >= 2);
  return lines;
}
