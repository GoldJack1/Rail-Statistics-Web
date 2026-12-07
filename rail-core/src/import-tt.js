#!/usr/bin/env node
/**
 * Import a Darwin/CIF MCA into day-*.sqlite.
 * Usage: node src/import-tt.js <cif-file> [YYYY-MM-DD] [ahead-days]
 * Only workings that run on each calendar day are written. ahead-days (default
 * TT_CIF_AHEAD_DAYS, else 14) also fills the following dates from the same file.
 * Darwin’s current operating day is never written (v8 already owns that file).
 */
import { createReadStream, openSync, readSync, closeSync } from "node:fs";
import { basename } from "node:path";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import { adoptUidOntoRid, openCatalog, openDayDb, refreshServiceJourney, upsertCall, upsertService } from "./db.js";
import { parseCifAa, upsertAssociation } from "./associations.js";
import {
  createStpPicker,
  cifImportDayYmds,
  longRangeAheadDays,
  parseCifBxAtoc,
  parseCifLocation,
  TT_IMPORT_BATCH_DAYS,
} from "./cif-schedule.js";
import { operatingDayYmd } from "./db.js";

const file = process.argv[2];
if (!file) {
  console.error("usage: node src/import-tt.js <cif-file> [YYYY-MM-DD] [ahead-days]");
  process.exit(1);
}

const startYmd = basename(file).match(/(\d{4}-\d{2}-\d{2})/)?.[1] || process.argv[3];
if (!startYmd) {
  console.error("pass a date YYYY-MM-DD as second arg if the filename has none");
  process.exit(1);
}

const ahead = longRangeAheadDays(process.argv[4] ?? process.env.TT_CIF_AHEAD_DAYS);
const DATA_DIR = process.env.DATA_DIR ?? "./data";
// TT_OUT_DIR builds the day files somewhere else (refresh-future-timetable.js), using the live catalog.
const OUT_DIR = process.env.TT_OUT_DIR || DATA_DIR;
const catalog = openCatalog(DATA_DIR);
const crsStmt = catalog.prepare(`SELECT crs FROM tiploc WHERE tiploc = ?`);
const nameByCrs = catalog.prepare(`SELECT name FROM tiploc WHERE crs = ? LIMIT 1`);
const nameByTpl = catalog.prepare(`SELECT name FROM tiploc WHERE tiploc = ?`);
const crsCache = new Map();

function openCifLines(path) {
  const fd = openSync(path, "r");
  const magic = Buffer.alloc(2);
  readSync(fd, magic, 0, 2, 0);
  closeSync(fd);
  let input = createReadStream(path);
  if (magic[0] === 0x1f && magic[1] === 0x8b) input = input.pipe(createGunzip());
  return createInterface({ input, crlfDelay: Infinity });
}

function crsForTpl(tpl) {
  const key = String(tpl).toUpperCase();
  if (crsCache.has(key)) return crsCache.get(key);
  const row = crsStmt.get(key);
  const crs = row?.crs || null;
  crsCache.set(key, crs);
  return crs;
}

function ridForUid(day, uid) {
  const existing = day.uidStmt.get(uid);
  if (existing?.rid) return existing;
  return { rid: `${day.compact}${uid}`, service_type: null };
}

function stationName(crs, tpl) {
  if (crs) {
    const byCrs = nameByCrs.get(crs);
    if (byCrs?.name) return byCrs.name;
  }
  if (tpl) {
    const byTpl = nameByTpl.get(String(tpl).toUpperCase());
    if (byTpl?.name) return byTpl.name;
  }
  return null;
}

function flush(currents) {
  for (const current of currents) {
    if (!current) continue;
    const { day } = current;
    const darwinPassenger = current.hadExisting && current.existingType !== "freight";
    if (darwinPassenger) current.svc.service_type = "passenger";
    upsertService(day.db, current.svc, { overlay: Boolean(current.hadExisting) });
    if (current.svc.uid) adoptUidOntoRid(day.db, current.svc.uid, current.svc.rid);
    day.nSvc++;
    for (const c of current.calls) {
      upsertCall(day.db, c, { cifMerge: true });
      day.nCall++;
    }
    refreshServiceJourney(day.db, current.svc.rid, stationName);
  }
}

function makeCurrent(day, line) {
  const uid = line.slice(3, 9).trim();
  const trainId = line.slice(32, 36).trim() || null;
  const trainStatus = line.slice(29, 30).toUpperCase();
  const existing = day.uidStmt.get(uid);
  const found = existing?.rid ? existing : { rid: `${day.compact}${uid}`, service_type: null };
  return {
    day,
    hadExisting: Boolean(existing?.rid),
    existingType: found.service_type,
    svc: {
      rid: found.rid,
      uid,
      train_id: trainId,
      rs_id: null,
      toc: null,
      operator_name: null,
      origin_crs: null,
      origin_name: null,
      destination_crs: null,
      destination_name: null,
      via: null,
      service_type: trainStatus === "F" ? "freight" : "passenger",
      cancelled: 0,
      cancel_reason: null,
      delay_reason: null,
      is_charter: 0,
      category: line.slice(30, 32).trim() || null,
      headcode: trainId,
      updated_at: 1,
    },
    calls: [],
    seq: 0,
  };
}

function pushCall(current, rec, line) {
  const loc = parseCifLocation(rec, line);
  if (!loc?.tiploc) return;
  current.calls.push({
    rid: current.svc.rid,
    tiploc: loc.tiploc,
    crs: crsForTpl(loc.tiploc),
    seq: current.seq++,
    is_passing: loc.passing ? 1 : 0,
    cancelled: 0,
    platform: loc.platform,
    length_cars: null,
    formation: null,
    sta: loc.pta,
    std: loc.ptd,
    wta: loc.wta,
    wtd: loc.wtd,
    wtp: loc.passing ? loc.wtp || loc.wtd : loc.wtp,
    ata: null,
    atd: null,
    atp: null,
    eta: null,
    etd: null,
    etp: null,
    delay_minutes: null,
    status: null,
    live_kind: "scheduled",
    actual_source: null,
    updated_at: 1,
  });
}

async function importBatch(days) {
  for (const day of days) {
    day.uidStmt = day.db.prepare(
      `SELECT rid, service_type FROM services WHERE uid = ? COLLATE NOCASE
       ORDER BY CASE WHEN length(rid)=15 AND rid GLOB '[0-9]*' THEN 0 ELSE 1 END LIMIT 1`,
    );
    day.db.exec("BEGIN");
  }
  const stp = createStpPicker(days.map((day) => day.ymd));
  let ordinal = 0;
  for await (const line of openCifLines(file)) {
    if (line.startsWith("BS")) stp.add(line, ordinal++);
  }
  ordinal = 0;
  let currents = [];
  try {
    for await (const line of openCifLines(file)) {
      const rec = line.slice(0, 2);
      if (rec === "AA") {
        for (const day of days) {
          const assoc = parseCifAa(line, day.ymd, (uid) => ridForUid(day, uid).rid);
          if (assoc) upsertAssociation(day.db, assoc);
        }
        continue;
      }
      if (rec === "BS") {
        flush(currents);
        const uid = line.slice(3, 9).trim();
        const mine = ordinal++;
        currents = days.filter((day) => stp.wins(day.ymd, uid, mine)).map((day) => makeCurrent(day, line));
        continue;
      }
      if (!currents.length) continue;
      if (rec === "BX") {
        const toc = parseCifBxAtoc(line);
        if (!toc) continue;
        for (const current of currents) {
          current.svc.toc = toc;
          current.svc.operator_name = toc;
        }
        continue;
      }
      if (rec === "LO" || rec === "LI" || rec === "LT") {
        for (const current of currents) pushCall(current, rec, line);
      }
    }
    flush(currents);
    for (const day of days) {
      day.db.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('timetable_imported', ?)`).run(day.ymd);
      day.db.exec("COMMIT");
      console.log(`imported ${day.nSvc} services, ${day.nCall} calls into day-${day.ymd}.sqlite`);
      day.db.close();
    }
  } catch (err) {
    for (const day of days) {
      try {
        day.db.exec("ROLLBACK");
      } catch {
        /* not in a transaction */
      }
      try {
        day.db.close();
      } catch {
        /* */
      }
    }
    throw err;
  }
}

/**
 * upsertCall looks a stop up by train and place and compiles the same statements every time.
 * Reuse them, and on a scratch build add the index that lookup needs (it otherwise scans the place).
 */
function tuneForImport(db) {
  if (OUT_DIR !== DATA_DIR) db.exec("CREATE INDEX IF NOT EXISTS idx_calls_rid_tiploc ON calls (rid, tiploc)");
  const prepare = db.prepare.bind(db);
  const cache = new Map();
  db.prepare = (sql) => {
    let statement = cache.get(sql);
    if (!statement) cache.set(sql, (statement = prepare(sql)));
    return statement;
  };
  return db;
}

const skipToday = operatingDayYmd();
const ymds = cifImportDayYmds(startYmd, ahead, skipToday);
console.log(
  `CIF/DTD import ${file} from ${startYmd} for ${ahead + 1} calendar days (skip Darwin day ${skipToday}, ${ymds.length} files)`,
);
for (let offset = 0; offset < ymds.length; offset += TT_IMPORT_BATCH_DAYS) {
  const batchYmds = ymds.slice(offset, offset + TT_IMPORT_BATCH_DAYS);
  const days = batchYmds.map((ymd) => ({
    ymd,
    compact: ymd.replace(/-/g, ""),
    db: tuneForImport(openDayDb(OUT_DIR, ymd)),
    nSvc: 0,
    nCall: 0,
    uidStmt: null,
  }));
  await importBatch(days);
}
catalog.close();
