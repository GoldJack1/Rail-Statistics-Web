import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStpPicker } from "./cif-schedule.js";
import { dayPath, openDayDb } from "./db.js";
import { daysToRebuild, NO_TRAINS, publishDay } from "./refresh-future-timetable.js";

const bs = (uid, from, to, stp) => `BSN${uid}${from}${to}1111111`.padEnd(79) + stp;

test("an overlay or cancellation replaces the permanent schedule on its dates", () => {
  const lines = [
    bs("A00001", "261213", "270515", "P"),
    bs("A00001", "261215", "261215", "O"),
    bs("A00001", "261216", "261216", "C"),
  ];
  const picker = createStpPicker(["2026-12-14", "2026-12-15", "2026-12-16"]);
  lines.forEach((line, i) => picker.add(line, i));
  const winners = (ymd) => lines.map((_, i) => picker.wins(ymd, "A00001", i));
  assert.deepEqual(winners("2026-12-14"), [true, false, false]);
  assert.deepEqual(winners("2026-12-15"), [false, true, false]);
  assert.deepEqual(winners("2026-12-16"), [false, false, false]);
});

function addTrain(db, rid, uid, platform, updatedAt = 1) {
  db.prepare("INSERT INTO services (rid, uid, updated_at) VALUES (?, ?, ?)").run(rid, uid, updatedAt);
  db.prepare("INSERT INTO calls (rid, tiploc, seq, platform, updated_at) VALUES (?, 'SLFDCT', 0, ?, ?)").run(rid, platform, updatedAt);
}

test("publishing replaces timetable rows and keeps live ones", () => {
  const dir = mkdtempSync(join(tmpdir(), "tt-publish-"));
  const live = openDayDb(join(dir, "live"), "2026-12-15");
  const staged = openDayDb(join(dir, "stage"), "2026-12-15");
  addTrain(live, "20261215A00001", "A00001", "1");
  addTrain(live, "20261215WITHDRAWN", "W00001", "1");
  addTrain(live, "202612157000001", "L00001", "2", 99);
  addTrain(staged, "20261215A00001", "A00001", "3");
  addTrain(staged, "20261215N00001", "N00001", "3");
  addTrain(staged, "20261215L00001", "L00001", "4");
  staged.close();
  const result = publishDay(live, dayPath(join(dir, "stage"), "2026-12-15"), "2026-12-15");
  assert.equal(result.published, true);
  const rows = live.prepare("SELECT s.uid, c.platform FROM services s JOIN calls c ON c.rid = s.rid ORDER BY s.uid").all();
  assert.deepEqual(rows.map((r) => `${r.uid}:${r.platform}`), ["A00001:3", "L00001:2", "N00001:3"]);
});

test("a short source file leaves the day alone", () => {
  const dir = mkdtempSync(join(tmpdir(), "tt-short-"));
  const live = openDayDb(join(dir, "live"), "2026-12-15");
  openDayDb(join(dir, "stage"), "2026-12-15").close();
  addTrain(live, "20261215A00001", "A00001", "1");
  const result = publishDay(live, dayPath(join(dir, "stage"), "2026-12-15"), "2026-12-15");
  assert.equal(result.published, false);
  assert.equal(live.prepare("SELECT COUNT(*) AS n FROM services").get().n, 1);
});

test("Christmas Day may be almost empty, but not completely", () => {
  const publish = (stagedTrains) => {
    const dir = mkdtempSync(join(tmpdir(), "tt-xmas-"));
    const live = openDayDb(join(dir, "live"), "2026-12-25");
    const staged = openDayDb(join(dir, "stage"), "2026-12-25");
    for (const uid of ["A00001", "A00002", "A00003"]) addTrain(live, `20261225${uid}`, uid, "1");
    for (const uid of stagedTrains) addTrain(staged, `20261225${uid}`, uid, "1");
    staged.close();
    return publishDay(live, dayPath(join(dir, "stage"), "2026-12-25"), "2026-12-25").published;
  };
  assert.equal(publish(["Q00001"]), true);
  assert.equal(publish([]), false);
});

test("dates past the published timetable get no day file, and Sunday only forces the near ones", () => {
  const dir = mkdtempSync(join(tmpdir(), "tt-range-"));
  const hold = (ymd, fingerprint) => {
    const db = openDayDb(dir, ymd);
    db.prepare("INSERT INTO meta (key, value) VALUES ('timetable_fingerprint', ?)").run(fingerprint);
    db.close();
  };
  hold("2026-12-14", "same");
  hold("2027-09-15", "same");
  const ymds = ["2026-12-14", "2027-09-15", "2027-09-16", "2027-12-12"];
  const fingerprints = new Map([
    ["2026-12-14", "same"],
    ["2027-09-15", "same"],
    ["2027-09-16", "new"],
    ["2027-12-12", NO_TRAINS],
  ]);
  const pick = (today, full) => daysToRebuild(dir, ymds, fingerprints, { today, full, fullUntil: "2027-03-14" });
  assert.deepEqual(pick("2026-12-08"), ["2027-09-16"]);
  assert.deepEqual(pick("2026-12-13"), ["2026-12-14", "2027-09-16"]);
  assert.deepEqual(pick("2026-12-08", true), ["2026-12-14", "2027-09-15", "2027-09-16"]);
});
