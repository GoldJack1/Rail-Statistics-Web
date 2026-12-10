/** Learns the berth timings from the stored TD steps, off the thread that serves requests. */
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { workerData } from "node:worker_threads";
import { createTimings, londonDay, median, openLearned, stepTime } from "./berth-times.js";
import { addCalendarDays, londonCalendarYmd } from "./calendar-day.js";
import { dayPath } from "./db.js";

const DAYS = Number(process.env.BERTH_LEARN_DAYS) || 7;
const BATCH = 20_000;
const IDLE_MS = 30_000;

const learned = openLearned(workerData.path);
const timings = createTimings();
for (const row of learned.prepare(`SELECT area, berth, cls, tiploc, samples FROM berth_times`).iterate()) {
  timings.samples.set(`${row.area}|${row.berth}|${row.cls}|${row.tiploc}`, JSON.parse(row.samples));
}

const progressOf = learned.prepare(`SELECT last_row FROM progress WHERE day = ?`);
const saveProgress = learned.prepare(`INSERT OR REPLACE INTO progress (day, last_row) VALUES (?, ?)`);
const saveTiming = learned.prepare(
  `INSERT OR REPLACE INTO berth_times (area, berth, cls, tiploc, samples, secs, n) VALUES (?, ?, ?, ?, ?, ?, ?)`,
);
const position = new Map();

function save() {
  learned.exec("BEGIN");
  for (const key of timings.dirty) {
    const list = timings.samples.get(key);
    saveTiming.run(...key.split("|"), JSON.stringify(list), median(list), list.length);
  }
  for (const [day, row] of position) saveProgress.run(day, row);
  learned.exec("COMMIT");
  timings.dirty.clear();
}

/** Reads the next steps of a day; false when it has no more. */
function readBatch(ymd) {
  const file = dayPath(workerData.dataDir, ymd);
  if (!existsSync(file)) return false;
  const after = position.get(ymd) ?? progressOf.get(ymd)?.last_row ?? 0;
  const db = new DatabaseSync(file, { readOnly: true, timeout: 5_000 });
  let rows;
  try {
    rows = db
      .prepare(
        `SELECT rowid AS row, headcode, area_id, berth, msg_type, tiploc, received_at,
                CAST(json_extract(json, '$.' || msg_type || '_MSG.time') AS INTEGER) AS sent
         FROM td_events WHERE rowid > ? ORDER BY rowid LIMIT ${BATCH}`,
      )
      .all(after);
  } finally {
    db.close();
  }
  for (const row of rows) {
    // A step can be filed under more than one day; it is learned from once.
    if ((row.msg_type !== "CA" && row.msg_type !== "CC") || londonDay(row.received_at) !== ymd) continue;
    timings.step({ area: row.area_id, headcode: row.headcode, berth: row.berth, tiploc: row.tiploc, at: stepTime(row) });
  }
  if (rows.length) position.set(ymd, rows[rows.length - 1].row);
  return rows.length === BATCH;
}

let unsaved = 0;
for (;;) {
  try {
    const today = londonCalendarYmd();
    for (let back = DAYS - 1; back >= 0; back--) {
      const ymd = addCalendarDays(today, -back);
      while (readBatch(ymd)) {
        if (++unsaved >= 10) {
          save();
          unsaved = 0;
        }
        // Give the disk and the other threads a turn while catching up.
        await sleep(20);
      }
    }
    timings.sweep(Date.now());
    save();
    unsaved = 0;
  } catch (err) {
    console.error("berth learner:", err.message);
  }
  await sleep(IDLE_MS);
}
