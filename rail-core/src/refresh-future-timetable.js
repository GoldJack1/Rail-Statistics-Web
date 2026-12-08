#!/usr/bin/env node
/**
 * Rebuild the future day files from the latest timetable file (Network Rail's daily SCHEDULE JSON,
 * or a long-range CIF), so planned changes (new calls, platforms, withdrawals) reach them. Each date is built aside and then copied into the live file
 * in one short transaction; the file itself is never replaced, because the query server holds it open.
 *
 * With the JSON file only the dates whose trains changed are rebuilt. Sundays also rebuild the
 * next 95 days (TT_REFRESH_FULL_DAYS) whatever changed, and TT_REFRESH_FULL=1 rebuilds every date.
 * The JSON run looks 400 days ahead (TT_REFRESH_DAYS), which is further than Network Rail publishes,
 * so a date with no trains and no day file is left out rather than offered as an empty day.
 *
 * Usage: node src/refresh-future-timetable.js <json-or-cif-file> [from-YYYY-MM-DD] [to-YYYY-MM-DD]
 */
import "./load-env.js";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { fingerprintNrDays } from "./build-nr-days.js";
import { addCalendarDays } from "./calendar-day.js";
import { TT_IMPORT_BATCH_DAYS } from "./cif-schedule.js";
import { dayPath, openDayDb, operatingDayYmd } from "./db.js";

/** Rows written by the CIF importer carry this; anything a live feed has touched is later. */
const FROM_TIMETABLE = "updated_at <= 1";

function sharedColumns(db, table) {
  const staged = new Set(db.prepare(`PRAGMA stage.table_info(${table})`).all().map((c) => c.name));
  return db
    .prepare(`PRAGMA main.table_info(${table})`)
    .all()
    .filter((c) => staged.has(c.name) && !(c.pk && c.name === "id"))
    .map((c) => c.name)
    .join(", ");
}

/**
 * Swap a day's timetable rows for the staged ones, keeping services a live feed already updated.
 * Refuses a staged day with under half the trains, which means a short or broken source file.
 * Almost nothing runs on Christmas Day or Boxing Day, so there only an empty day is refused.
 */
export function publishDay(db, stagedPath, ymd, fingerprint = null) {
  db.prepare("ATTACH DATABASE ? AS stage").run(stagedPath);
  try {
    const before = db.prepare(`SELECT COUNT(*) AS n FROM main.services WHERE ${FROM_TIMETABLE}`).get().n;
    const staged = db.prepare("SELECT COUNT(*) AS n FROM stage.services").get().n;
    const quietDay = /-12-2[56]$/.test(ymd);
    if (quietDay ? staged === 0 && before > 0 : staged < before / 2) return { published: false, before, staged };
    const services = sharedColumns(db, "services");
    const calls = sharedColumns(db, "calls");
    const associations = sharedColumns(db, "associations");
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(`
        DELETE FROM main.calls WHERE rid NOT IN (SELECT rid FROM main.services WHERE NOT (${FROM_TIMETABLE}));
        DELETE FROM main.services WHERE ${FROM_TIMETABLE};
        CREATE TEMP TABLE incoming AS SELECT rid FROM stage.services
          WHERE rid NOT IN (SELECT rid FROM main.services)
            AND IFNULL(uid, '') NOT IN (SELECT uid FROM main.services WHERE uid IS NOT NULL);
        INSERT INTO main.services (${services}) SELECT ${services} FROM stage.services WHERE rid IN (SELECT rid FROM incoming);
        INSERT INTO main.calls (${calls}) SELECT ${calls} FROM stage.calls WHERE rid IN (SELECT rid FROM incoming);
        -- Timetable associations, including ones an older build stamped with the clock (timetable RIDs have a letter).
        DELETE FROM main.associations
          WHERE ${FROM_TIMETABLE} OR (main_rid GLOB '*[A-Z]*' AND assoc_rid GLOB '*[A-Z]*');
        INSERT OR REPLACE INTO main.associations (${associations}) SELECT ${associations} FROM stage.associations;
        DROP TABLE incoming;
      `);
      db.prepare(`INSERT OR REPLACE INTO main.meta (key, value) VALUES ('timetable_imported', ?)`).run(ymd);
      // Without a fingerprint (a CIF build) the next JSON run must not believe the day is current.
      if (fingerprint) db.prepare(`INSERT OR REPLACE INTO main.meta (key, value) VALUES ('timetable_fingerprint', ?)`).run(fingerprint);
      else db.exec("DELETE FROM main.meta WHERE key = 'timetable_fingerprint'");
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return { published: true, before, staged };
  } finally {
    db.exec("DETACH DATABASE stage");
  }
}

/** What fingerprintNrDays gives a date the file has no trains for. */
export const NO_TRAINS = createHash("sha1").update("").digest("hex");

/**
 * The dates to rebuild: those the timetable file has changed, plus on a Sunday every date up to
 * fullUntil. A date past the end of the published timetable is skipped until it has trains.
 */
export function daysToRebuild(dataDir, ymds, fingerprints, { today, full = false, fullUntil }) {
  const published = ymds.filter((ymd) => fingerprints.get(ymd) !== NO_TRAINS || existsSync(dayPath(dataDir, ymd)));
  if (full) return published;
  const sunday = new Date(`${today}T12:00:00Z`).getUTCDay() === 0;
  return published.filter((ymd) => {
    if (sunday && (!fullUntil || ymd <= fullUntil)) return true;
    if (!existsSync(dayPath(dataDir, ymd))) return true;
    const db = openDayDb(dataDir, ymd);
    try {
      const held = db.prepare("SELECT value FROM meta WHERE key = 'timetable_fingerprint'").get()?.value;
      return held !== fingerprints.get(ymd);
    } finally {
      db.close();
    }
  });
}

async function main() {
  const [file, fromArg, toArg] = process.argv.slice(2);
  if (!file) {
    console.error("usage: node src/refresh-future-timetable.js <cif-file> [from] [to]");
    process.exit(1);
  }
  const dataDir = process.env.DATA_DIR ?? "./data";
  const staging = join(dataDir, ".tt-staging");
  const today = operatingDayYmd();
  const from = fromArg && fromArg > today ? fromArg : addCalendarDays(today, 1);
  const json = /\.json(\.gz)?$/i.test(file);
  // A CIF build has no fingerprints to spot the end of the data with, so it keeps the short range.
  const to = toArg || addCalendarDays(today, Number(process.env.TT_REFRESH_DAYS) || (json ? 400 : 95));
  const fullUntil = addCalendarDays(today, Number(process.env.TT_REFRESH_FULL_DAYS) || 95);
  const ymds = [];
  for (let ymd = from; ymd <= to; ymd = addCalendarDays(ymd, 1)) ymds.push(ymd);
  const fingerprints = json ? await fingerprintNrDays(file, ymds) : new Map();
  const wanted = json
    ? daysToRebuild(dataDir, ymds, fingerprints, { today, full: process.env.TT_REFRESH_FULL === "1", fullUntil })
    : ymds;
  console.log(`future timetable: rebuilding ${wanted.length} of ${ymds.length} days`);
  const builder = json ? "build-nr-days.js" : "import-tt.js";
  let failed = 0;
  for (let i = 0; i < wanted.length; i += TT_IMPORT_BATCH_DAYS) {
    const batch = wanted.slice(i, i + TT_IMPORT_BATCH_DAYS);
    rmSync(staging, { recursive: true, force: true });
    const imported = spawnSync(
      process.execPath,
      [join(import.meta.dirname, builder), file, ...(json ? [batch.join(",")] : [batch[0], String(batch.length - 1)])],
      { stdio: "inherit", env: { ...process.env, DATA_DIR: dataDir, TT_OUT_DIR: staging } },
    );
    if (imported.status !== 0) throw new Error(`${builder} failed for ${batch[0]}`);
    for (const ymd of batch) {
      const db = openDayDb(dataDir, ymd);
      try {
        const result = publishDay(db, dayPath(staging, ymd), ymd, fingerprints.get(ymd));
        // The query server keeps day files open, so shrink the write log the publish left behind.
        db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
        if (!result.published) failed++;
        console.log(ymd, result.published ? "refreshed" : "KEPT OLD (source looks short)", `${result.before} -> ${result.staged}`);
      } finally {
        db.close();
      }
    }
  }
  rmSync(staging, { recursive: true, force: true });
  if (failed) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
