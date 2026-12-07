#!/usr/bin/env node
/**
 * Build day files for future dates from Network Rail's daily SCHEDULE JSON: every train
 * (passenger, freight, empty, bus, ship) with platforms, path and line, planned traction and
 * allowances, plus joins, splits and onward workings.
 *
 * Usage: TT_OUT_DIR=<scratch> node src/build-nr-days.js <toc-full.json> <from-YYYY-MM-DD> [ahead-days]
 *        TT_OUT_DIR=<scratch> node src/build-nr-days.js <toc-full.json> <date,date,...>
 */
import "./load-env.js";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import { pathToFileURL } from "node:url";
import { addCalendarDays } from "./calendar-day.js";
import { jsonScheduleRunsOn, workingFromScheduleJson } from "./cif-overlay.js";
import { openCatalog, openDayDb, refreshServiceJourney } from "./db.js";
import { scheduleDocument } from "./schedule-notes.js";
import { formatTiplocName } from "./tiploc-names.js";

/** Cancellation beats overlay, which beats a new short-notice train, which beats the permanent one. */
const STP_PRECEDENCE = { C: 4, O: 3, N: 2, P: 1 };
const FREIGHT_STATUS = new Set(["F", "2", "T", "3"]);
const DAY_OFFSET = { N: 1, P: -1 };

const SCHEDULE_LINE = '{"JsonScheduleV1"';
const ASSOCIATION_LINE = '{"JsonAssociationV1"';

function lines(file) {
  const raw = createReadStream(file);
  const input = /\.gz$/i.test(file) ? raw.pipe(createGunzip()) : raw;
  return createInterface({ input, crlfDelay: Infinity });
}

/** Keep the strongest version of `key`; a later record of equal strength replaces an earlier one. */
function prefer(map, key, stp, value) {
  const rank = STP_PRECEDENCE[stp] || 0;
  const held = map.get(key);
  if (held && held.rank > rank) return;
  map.set(key, { rank, stp, ...value });
}

function associationFields(a) {
  return {
    CIF_stp_indicator: a.CIF_stp_indicator,
    schedule_start_date: String(a.assoc_start_date || "").slice(0, 10),
    schedule_end_date: String(a.assoc_end_date || "").slice(0, 10),
    schedule_days_runs: a.assoc_days,
  };
}

/** First pass: which record wins for each train, and each association, on each date. */
async function pickWinners(file, dates, { hashes = false } = {}) {
  const trains = dates.map(() => new Map());
  const links = dates.map(() => new Map());
  let ordinal = 0;
  for await (const line of lines(file)) {
    if (line.startsWith(SCHEDULE_LINE)) {
      const mine = ordinal++;
      const s = JSON.parse(line).JsonScheduleV1;
      const uid = String(s.CIF_train_uid || "").trim().toUpperCase();
      if (!uid) continue;
      let hash = null;
      dates.forEach((ymd, i) => {
        if (jsonScheduleRunsOn(s, ymd, { cancellations: true })) {
          if (hashes && !hash) hash = createHash("md5").update(line).digest("base64");
          prefer(trains[i], uid, s.CIF_stp_indicator, { ordinal: mine, hash });
        }
      });
    } else if (line.startsWith(ASSOCIATION_LINE)) {
      const a = JSON.parse(line).JsonAssociationV1;
      const mainUid = String(a.main_train_uid || "").trim().toUpperCase();
      const assocUid = String(a.assoc_train_uid || "").trim().toUpperCase();
      const tiploc = String(a.location || "").trim().toUpperCase();
      if (!mainUid || !assocUid) continue;
      const fields = associationFields(a);
      const key = `${mainUid}|${assocUid}|${tiploc}|${a.base_location_suffix || ""}`;
      dates.forEach((ymd, i) => {
        if (!jsonScheduleRunsOn(fields, ymd, { cancellations: true })) return;
        prefer(links[i], key, a.CIF_stp_indicator, {
          mainUid,
          assocUid,
          tiploc,
          category: String(a.category || "").trim().toUpperCase(),
          dayOffset: DAY_OFFSET[a.date_indicator] || 0,
        });
      });
    }
  }
  return { trains, links };
}

function cachePrepare(db) {
  const prepare = db.prepare.bind(db);
  const cache = new Map();
  db.prepare = (sql) => {
    let statement = cache.get(sql);
    if (!statement) cache.set(sql, (statement = prepare(sql)));
    return statement;
  };
  return db;
}

/** Station codes and names, preferring them in the same order the query server does. */
function catalogLookups(dataDir) {
  const catalog = openCatalog(dataDir);
  const crsByTpl = new Map();
  const nameByTpl = new Map();
  const nameByCrs = new Map();
  const hasCorpus = catalog.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'corpus'").get();
  for (const table of hasCorpus ? ["corpus", "tiploc"] : ["tiploc"]) {
    for (const row of catalog.prepare(`SELECT tiploc, crs, name FROM ${table}`).all()) {
      const tpl = String(row.tiploc || "").toUpperCase();
      if (table === "tiploc" && row.crs) crsByTpl.set(tpl, row.crs);
      if (!row.name) continue;
      if (!nameByTpl.has(tpl)) nameByTpl.set(tpl, row.name);
      if (row.crs && !nameByCrs.has(row.crs)) nameByCrs.set(row.crs, row.name);
    }
  }
  catalog.close();
  return {
    crs: (tpl) => crsByTpl.get(tpl) || null,
    name: (crs, tpl) => {
      const official = nameByTpl.get(String(tpl || "").toUpperCase()) || (crs && nameByCrs.get(crs)) || null;
      return official ? formatTiplocName(tpl, official, []) : null;
    },
  };
}

function writeTrain(day, schedule, working, lookup) {
  const rid = `${day.compact}${working.uid}`;
  const status = String(schedule.train_status || "").trim().toUpperCase();
  const toc = String(schedule.atoc_code || "").trim() || null;
  const headcode = String(working.headcode || "").trim() || null;
  const freight = FREIGHT_STATUS.has(status) || ["4", "6", "7", "8"].includes((headcode || "").charAt(0));
  day.service.run(
    rid,
    working.uid,
    headcode,
    toc,
    toc,
    freight ? "freight" : "passenger",
    working.schedule.category || null,
    headcode,
    working.powerType,
    working.timingLoad,
    JSON.stringify(scheduleDocument(working)),
  );
  working.locs.forEach((loc, seq) => {
    day.call.run(
      rid,
      loc.tiploc,
      lookup.crs(loc.tiploc),
      seq,
      loc.passing ? 1 : 0,
      loc.platform || null,
      loc.pta,
      loc.ptd,
      loc.wta,
      loc.wtd,
      loc.wtp,
      loc.path,
      loc.line,
    );
  });
  refreshServiceJourney(day.db, rid, lookup.name);
  day.trains++;
}

/** One day either side, so an overnight join or onward working can find its other train. */
function withNeighbours(ymds) {
  return [...new Set(ymds.flatMap((ymd) => [addCalendarDays(ymd, -1), ymd, addCalendarDays(ymd, 1)]))].sort();
}

/** Every join, split and onward working that belongs in a day file, with the days it belongs to. */
function* dayLinks(dates, trains, links) {
  const index = new Map(dates.map((ymd, i) => [ymd, i]));
  const runs = (i, uid) => {
    const winner = trains[i]?.get(uid);
    return Boolean(winner && winner.stp !== "C");
  };
  for (let i = 0; i < links.length; i++) {
    for (const link of links[i].values()) {
      const other = addCalendarDays(dates[i], link.dayOffset);
      if (link.stp === "C" || !["VV", "JJ", "NP"].includes(link.category)) continue;
      if (!runs(i, link.mainUid) || !runs(index.get(other), link.assocUid)) continue;
      yield {
        ...link,
        days: new Set([dates[i], other]),
        mainRid: `${dates[i].replace(/-/g, "")}${link.mainUid}`,
        assocRid: `${other.replace(/-/g, "")}${link.assocUid}`,
      };
    }
  }
}

/**
 * A fingerprint of everything the file says about each date. It changes only when a train, join or
 * split on that date changes, however the daily file orders its records.
 */
export async function fingerprintNrDays(file, ymds) {
  if (!ymds.length) return new Map();
  const dates = withNeighbours(ymds);
  const { trains, links } = await pickWinners(file, dates, { hashes: true });
  const parts = new Map(ymds.map((ymd) => [ymd, []]));
  for (const [ymd, list] of parts) {
    for (const [uid, winner] of trains[dates.indexOf(ymd)]) {
      if (winner.stp !== "C") list.push(`${uid}:${winner.hash}`);
    }
  }
  for (const link of dayLinks(dates, trains, links)) {
    const entry = `${link.mainRid}>${link.assocRid}:${link.category}:${link.tiploc}`;
    for (const ymd of link.days) parts.get(ymd)?.push(entry);
  }
  return new Map([...parts].map(([ymd, list]) => [ymd, createHash("sha1").update(list.sort().join("\n")).digest("hex")]));
}

export async function buildNrDays({ file, ymds, outDir, dataDir }) {
  if (!ymds.length) return [];
  const dates = withNeighbours(ymds);
  const { trains, links } = await pickWinners(file, dates);
  const lookup = catalogLookups(dataDir);
  const days = ymds.map((ymd) => {
    const db = cachePrepare(openDayDb(outDir, ymd));
    db.exec("BEGIN");
    return {
      ymd,
      db,
      compact: ymd.replace(/-/g, ""),
      trains: 0,
      associations: 0,
      service: db.prepare(
        `INSERT OR REPLACE INTO services (rid, uid, train_id, toc, operator_name, service_type, category,
           headcode, power_type, timing_load, schedule_json, cancelled, is_charter, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1)`,
      ),
      call: db.prepare(
        `INSERT OR REPLACE INTO calls (rid, tiploc, crs, seq, is_passing, platform, sta, std, wta, wtd, wtp,
           path, line, cancelled, live_kind, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'scheduled', 1)`,
      ),
    };
  });
  const byYmd = new Map(days.map((day) => [day.ymd, day]));

  const wanted = new Map();
  days.forEach((day) => {
    for (const winner of trains[dates.indexOf(day.ymd)].values()) {
      if (winner.stp === "C") continue;
      if (!wanted.has(winner.ordinal)) wanted.set(winner.ordinal, []);
      wanted.get(winner.ordinal).push(day);
    }
  });
  let ordinal = 0;
  for await (const line of lines(file)) {
    if (!line.startsWith(SCHEDULE_LINE)) continue;
    const targets = wanted.get(ordinal++);
    if (!targets) continue;
    const schedule = JSON.parse(line).JsonScheduleV1;
    const working = workingFromScheduleJson(schedule, { source: "itps-json" });
    if (!working) continue;
    for (const day of targets) writeTrain(day, schedule, working, lookup);
  }

  for (const link of dayLinks(dates, trains, links)) {
    for (const ymd of link.days) {
      const day = byYmd.get(ymd);
      if (!day) continue;
      day.db
        .prepare(
          `INSERT OR REPLACE INTO associations
             (main_rid, assoc_rid, category, tiploc, main_uid, assoc_uid, is_cancelled, is_deleted, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, 0, 1)`,
        )
        .run(link.mainRid, link.assocRid, link.category, link.tiploc, link.mainUid, link.assocUid);
      day.associations++;
    }
  }

  return days.map((day) => {
    day.db.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('timetable_imported', ?)`).run(day.ymd);
    day.db.exec("COMMIT");
    day.db.close();
    return { ymd: day.ymd, trains: day.trains, associations: day.associations };
  });
}

async function main() {
  const [file, from, ahead = "0"] = process.argv.slice(2);
  const outDir = process.env.TT_OUT_DIR;
  if (!file || !/^\d{4}-\d{2}-\d{2}(,\d{4}-\d{2}-\d{2})*$/.test(from || "") || !outDir) {
    console.error("usage: TT_OUT_DIR=<scratch> node src/build-nr-days.js <toc-full.json> <from> [ahead-days]");
    process.exit(1);
  }
  const ymds = from.includes(",")
    ? from.split(",").sort()
    : Array.from({ length: Number(ahead) + 1 }, (_, i) => addCalendarDays(from, i));
  const built = await buildNrDays({ file, ymds, outDir, dataDir: process.env.DATA_DIR ?? "./data" });
  for (const day of built) console.log(`built ${day.ymd}: ${day.trains} trains, ${day.associations} associations`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
