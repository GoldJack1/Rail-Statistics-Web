import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { berthPredictor, createTimings, median, openLearned, trainClass } from "./berth-times.js";

const step = (berth, seconds, tiploc = null, headcode = "2U44") => ({ area: "D1", headcode, berth, tiploc, at: seconds * 1000 });

test("the time from each berth to the timing points ahead is measured", () => {
  const timings = createTimings();
  timings.step(step("0001", 0));
  timings.step(step("0002", 40));
  timings.step(step("0003", 100, "READING"));
  timings.step(step("0004", 160, "READING"));
  assert.deepEqual(timings.samples.get("D1|0001|stopping|READING"), [100]);
  assert.deepEqual(timings.samples.get("D1|0002|stopping|READING"), [60]);
  assert.equal(timings.samples.has("D1|0003|stopping|READING"), false);
});

test("a long quiet starts the train again", () => {
  const timings = createTimings();
  timings.step(step("0001", 0));
  timings.step(step("0002", 3600, "READING"));
  assert.equal(timings.samples.size, 0);
});

test("classes and middle values", () => {
  assert.equal(trainClass("1A23"), "express");
  assert.equal(trainClass("6M85"), "freight");
  assert.equal(trainClass(""), null);
  assert.equal(median([90, 60, 300]), 90);
});

test("a train's next call is timed from the berth it is in", () => {
  const dir = mkdtempSync(join(tmpdir(), "berths-"));
  const path = join(dir, "learned.sqlite");
  const learned = openLearned(path);
  learned.prepare(`INSERT INTO berth_times VALUES ('D1', '0002', 'stopping', 'READING', '[60,60,60]', 60, 3)`).run();
  learned.close();
  const day = new DatabaseSync(":memory:");
  day.exec(`CREATE TABLE td_events (headcode TEXT, area_id TEXT, berth TEXT, msg_type TEXT, json TEXT, received_at INTEGER)`);
  const now = Date.parse("2026-12-10T10:00:00Z");
  day.prepare(`INSERT INTO td_events VALUES ('2U44', 'D1', '0002', 'CA', ?, ?)`).run(JSON.stringify({ CA_MSG: { time: String(now - 20_000) } }), now - 17_000);
  const predictor = berthPredictor({ path });
  const timeline = [{ tiploc: "READING", arrive: now + 120_000, depart: now + 180_000 }];
  assert.deepEqual(predictor.predict(day, "2U44", timeline, now), { index: 0, eta: now + 40_000 });
  assert.equal(predictor.predict(day, "2U44", [{ tiploc: "YORK", arrive: now, depart: now }], now), null);
  predictor.close();
});
