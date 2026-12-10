/**
 * How long trains take from each signalling berth to the timing points ahead of it.
 *
 * Nobody publishes where most berths are. The Train Describer does say when a train enters one,
 * to the second, and SMART says which steps are at a timing point, so the time between the two
 * can be measured every time a train goes past. A worker reads the steps the ingest has stored,
 * keeps the last few timings for each berth, and the radar reads their middle value.
 */
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Worker } from "node:worker_threads";
import { londonCalendarYmd } from "./calendar-day.js";
import { isSignallingBerth } from "./td-match.js";

/** Longer than this from a berth to a timing point is not learned from. */
const WINDOW_MS = 10 * 60_000;
/** Timing points measured to from each berth entry. */
const AHEAD = 3;
/** Timings kept for each berth, so a change to the timetable or the line shows through. */
const KEPT = 15;
/** Fewer timings than this are not trusted. */
export const MIN_SAMPLES = 3;
/** How old a step can be and still say where a train is. */
const FRESH_MS = 8 * 60_000;

export const learnedPath = () => resolve(process.env.BERTH_DB || "./data/berth-times.sqlite");

/** Trains that run alike, from the first digit of the headcode. */
export function trainClass(headcode) {
  const digit = String(headcode || "")[0];
  if (digit === "1" || digit === "9") return "express";
  if (digit === "2") return "stopping";
  if (digit === "3" || digit === "5") return "empty";
  return "04678".includes(digit) && digit ? "freight" : null;
}

export const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

const days = new Map();
/**
 * `londonCalendarYmd` builds a date formatter each time, which over millions of steps runs the
 * machine out of memory, so it is asked once for each hour.
 */
export function londonDay(ms) {
  const hour = Math.floor(ms / 3_600_000);
  let ymd = days.get(hour);
  if (!ymd) {
    if (days.size > 500) days.clear();
    days.set(hour, (ymd = londonCalendarYmd(new Date(hour * 3_600_000))));
  }
  return ymd;
}

/** The timings in memory. `step` takes the stored steps oldest first. */
export function createTimings() {
  const samples = new Map();
  const dirty = new Set();
  const trails = new Map();
  let swept = 0;

  function add(key, seconds) {
    let list = samples.get(key);
    if (!list) samples.set(key, (list = []));
    list.push(seconds);
    if (list.length > KEPT) list.shift();
    dirty.add(key);
  }

  function step({ area, headcode, berth, tiploc, at }) {
    const cls = trainClass(headcode);
    if (!area || !berth || !cls || isSignallingBerth(berth)) return;
    // Swept as the steps go by, so catching up on a week of them holds no more than one day's trains.
    if (at - swept > WINDOW_MS) {
      sweep(at);
      swept = at;
    }
    const who = `${area}|${headcode}`;
    let trail = trails.get(who);
    // A headcode quiet for this long is another journey.
    if (!trail || at - trail.at > WINDOW_MS || at < trail.at) trails.set(who, (trail = { at, tiploc: null, entries: [] }));
    // Only the first step at a place is an arrival; the ones after it include the wait there.
    if (tiploc && tiploc !== trail.tiploc) {
      for (const entry of trail.entries) {
        if (at - entry.at > WINDOW_MS || entry.reached.length >= AHEAD || at <= entry.at || entry.reached.includes(tiploc)) continue;
        entry.reached.push(tiploc);
        add(`${area}|${entry.berth}|${cls}|${tiploc}`, Math.round((at - entry.at) / 1000));
      }
      trail.tiploc = tiploc;
    }
    trail.at = at;
    trail.entries.push({ berth, at, reached: tiploc ? [tiploc] : [] });
    // An entry past the window is never measured again.
    while (trail.entries.length > 40 || at - trail.entries[0].at > WINDOW_MS) trail.entries.shift();
  }

  /** Drops the trails that have gone quiet. */
  function sweep(now) {
    for (const [who, trail] of trails) if (now - trail.at > WINDOW_MS) trails.delete(who);
  }

  return { step, sweep, samples, dirty };
}

export function openLearned(path = learnedPath()) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path, { timeout: 10_000 });
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS berth_times (
      area TEXT NOT NULL, berth TEXT NOT NULL, cls TEXT NOT NULL, tiploc TEXT NOT NULL,
      samples TEXT NOT NULL, secs INTEGER NOT NULL, n INTEGER NOT NULL,
      PRIMARY KEY (area, berth, cls, tiploc)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS progress (day TEXT PRIMARY KEY, last_row INTEGER NOT NULL);`);
  return db;
}

/**
 * Reads the learned timings for the radar. `predict` answers `{ index, eta }`: when a call of the timeline
 * will be reached, going by the berth the train is in. Another train with the same headcode is told apart
 * by its berth having to lead to one of this train's calls, at about the right time.
 */
export function berthPredictor({ path = learnedPath() } = {}) {
  let learned = null;
  let timing = null;
  const steps = new WeakMap();

  function open() {
    if (timing || !existsSync(path)) return timing;
    try {
      learned = new DatabaseSync(path, { readOnly: true, timeout: 200 });
      timing = learned.prepare(`SELECT tiploc, secs FROM berth_times WHERE area = ? AND berth = ? AND cls = ? AND n >= ${MIN_SAMPLES}`);
    } catch {
      timing = null;
    }
    return timing;
  }

  function predict(dayDb, headcode, timeline, now) {
    const cls = trainClass(headcode);
    if (!cls || !open()) return null;
    try {
      let recent = steps.get(dayDb);
      if (!recent) {
        recent = dayDb.prepare(
          `SELECT area_id, berth, msg_type, received_at,
                  CAST(json_extract(json, '$.' || msg_type || '_MSG.time') AS INTEGER) AS sent
           FROM td_events WHERE headcode = ? AND received_at > ? AND msg_type IN ('CA', 'CC')
           ORDER BY received_at DESC LIMIT 4`,
        );
        steps.set(dayDb, recent);
      }
      // Calls not long due or still to come.
      const first = timeline.findIndex((t) => t.arrive > now - 5 * 60_000);
      if (first < 0) return null;
      for (const row of recent.all(headcode, now - FRESH_MS)) {
        const at = stepTime(row);
        const reached = new Map(timing.all(row.area_id, row.berth, cls).map((t) => [t.tiploc, t.secs]));
        if (!reached.size) continue;
        for (let i = first; i < Math.min(timeline.length, first + 6); i++) {
          const seconds = reached.get(timeline[i].tiploc);
          if (seconds == null) continue;
          const eta = at + seconds * 1000;
          // Far from the booked and reported times is another train; long past is a step that was missed.
          if (Math.abs(eta - timeline[i].arrive) > 20 * 60_000 || eta < now - 90_000) continue;
          // Still not there: held at a signal, or about to arrive.
          return { index: i, eta: Math.max(eta, now + 5_000) };
        }
      }
    } catch {
      // The learned file is being written, or the day has no steps: the timetable stands.
    }
    return null;
  }

  return { predict, close: () => learned?.close() };
}

/** The time the signalling gave the step, unless it is far from when it arrived. */
export function stepTime(row) {
  return row.sent > 0 && Math.abs(row.sent - row.received_at) < 120_000 ? row.sent : row.received_at;
}

/** Learns on its own thread, from the last week of steps and then as they come in. */
export function startBerthLearner(dataDir) {
  if (process.env.BERTH_LEARN === "0") return null;
  const worker = new Worker(new URL("./berth-learn-worker.js", import.meta.url), {
    workerData: { dataDir: resolve(dataDir), path: learnedPath() },
    // A week of steps needs well under half of this; past it the thread stops rather than the machine.
    resourceLimits: { maxOldGenerationSizeMb: 1536 },
  });
  worker.on("error", (err) => console.error("berth learner stopped:", err.message));
  worker.unref();
  return worker;
}
