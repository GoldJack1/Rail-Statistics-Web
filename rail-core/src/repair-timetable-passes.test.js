import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { repairTimetablePasses } from "./repair-timetable-passes.js";

test("repairs stops stored as passes and leaves real passes alone", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE calls (tiploc TEXT, is_passing INTEGER, std TEXT, wta TEXT, wtd TEXT, wtp TEXT)");
  db.exec(`INSERT INTO calls VALUES
    ('LEEDS', 1, '14:27', '14:24', '14:27', '14:27'),
    ('LEEDSWJ', 1, NULL, NULL, NULL, '14:28'),
    ('HULL', 0, '13:15', NULL, '13:15', NULL)`);

  assert.equal(repairTimetablePasses(db), 1);
  assert.equal(repairTimetablePasses(db, { apply: true }), 1);
  assert.deepEqual(
    db.prepare("SELECT tiploc, is_passing, wtp FROM calls").all().map((r) => [r.tiploc, r.is_passing, r.wtp]),
    [["LEEDS", 0, null], ["LEEDSWJ", 1, "14:28"], ["HULL", 0, null]],
  );
  assert.equal(repairTimetablePasses(db), 0);
});
