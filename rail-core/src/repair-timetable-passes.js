#!/usr/bin/env node
/**
 * One-shot: put back passenger stops that the timetable import stored as passes
 * (activity "T" was read as a pass, and the departure was copied into wtp).
 * Re-importing cannot do this, as upsertCall keeps an existing wtp.
 * Counts only unless --apply is given.
 * Usage: node src/repair-timetable-passes.js [--apply] [YYYY-MM-DD] [YYYY-MM-DD-end]
 */
import "./load-env.js";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";

// A real pass has a pass time only, so it can never match this.
const WRONG_PASS = `is_passing = 1 AND wta IS NOT NULL AND wtd IS NOT NULL AND wtp = wtd`;

export function repairTimetablePasses(db, { apply = false } = {}) {
  if (!apply) return db.prepare(`SELECT COUNT(*) AS n FROM calls WHERE ${WRONG_PASS}`).get().n;
  return Number(db.prepare(`UPDATE calls SET is_passing = 0, wtp = NULL WHERE ${WRONG_PASS}`).run().changes);
}

function main(args) {
  const apply = args.includes("--apply");
  const [start, end = "9999-12-31"] = args.filter((a) => a !== "--apply");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start || "")) {
    console.error("usage: node src/repair-timetable-passes.js [--apply] YYYY-MM-DD [YYYY-MM-DD-end]");
    process.exit(1);
  }
  const dataDir = process.env.DATA_DIR ?? "./data";
  const days = readdirSync(dataDir)
    .map((n) => n.match(/^day-(\d{4}-\d{2}-\d{2})\.sqlite$/)?.[1])
    .filter((ymd) => ymd && ymd >= start && ymd <= end)
    .sort();
  for (const ymd of days) {
    const db = new DatabaseSync(join(dataDir, `day-${ymd}.sqlite`), { readOnly: !apply });
    db.exec("PRAGMA busy_timeout=120000");
    const n = repairTimetablePasses(db, { apply });
    db.close();
    console.log(`${ymd}: ${n} stops ${apply ? "repaired" : "to repair"}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main(process.argv.slice(2));
