/**
 * Builds the radar off the thread that serves requests: it takes a second or more, and every other
 * request would wait behind it.
 */
import "./load-env.js";
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { berthPredictor } from "./berth-times.js";
import { addCalendarDays } from "./calendar-day.js";
import { dayPath, operatingDayYmd } from "./db.js";
import { lookupConsistsForServices } from "./ptac-apply.js";
import { buildRadar, topSpeed } from "./radar.js";
import { tidyStationName } from "./tiploc-names.js";
import { tocDisplayName } from "./toc-names.js";

const { dataDir } = workerData;
const read = (file) => new DatabaseSync(file, { readOnly: true, timeout: 5_000 });
const berths = berthPredictor();
const days = new Map();
let catalog = null;

function openDay(ymd) {
  let db = days.get(ymd);
  if (db) return db;
  const file = dayPath(dataDir, ymd);
  if (!existsSync(file)) return null;
  days.set(ymd, (db = read(file)));
  return db;
}

/** The lowest top speed of the vehicles booked to each train, in mph. */
function vehicleTops(ymd, services) {
  const tops = new Map();
  for (const [rid, row] of lookupConsistsForServices(catalog, ymd, services)) {
    const top = topSpeed(row.json);
    if (top) tops.set(rid, top);
  }
  return tops;
}

parentPort.on("message", ({ id }) => {
  try {
    catalog ??= read(join(dataDir, "catalog.sqlite"));
    const now = Date.now();
    const ymd = operatingDayYmd();
    // Days gone by are let go of.
    const wanted = new Set([ymd, addCalendarDays(ymd, -1)]);
    for (const [day, db] of days) {
      if (wanted.has(day)) continue;
      db.close();
      days.delete(day);
    }
    const radar = buildRadar({
      openDay,
      catalog,
      ymd,
      now,
      name: tidyStationName,
      operatorName: tocDisplayName,
      berths,
      vehicleTops: (services) => vehicleTops(ymd, services),
    });
    parentPort.postMessage({ id, text: JSON.stringify(radar) });
  } catch (err) {
    parentPort.postMessage({ id, error: err.message });
  }
});
