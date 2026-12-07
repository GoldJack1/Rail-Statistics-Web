import { test } from "node:test";
import assert from "node:assert/strict";
import { anchorTime, adjustScheduledInstantForRailwayOvernight } from "./board-build.js";
import { londonInstant, parseClock } from "./calendar-day.js";
import { parseCifTime } from "./cif-schedule.js";
import { parseAtParam } from "./replay-at.js";

const FORMS = [
  ["9:05", "09:05:00"],
  ["14:59", "14:59:00"],
  ["14:59½", "14:59:30"],
  ["14:59¼", "14:59:15"],
  ["14:59¾", "14:59:45"],
  ["14:59:30", "14:59:30"],
  ["14:59:07.500", "14:59:07"],
  [" 14:59½ ", "14:59:30"],
];

test("every form of a stored clock places a train at the same instant", () => {
  for (const [text, wall] of FORMS) {
    const want = `2026-12-15T${wall}.000Z`;
    assert.equal(londonInstant("2026-12-15", text)?.toISOString(), want, text);
    assert.equal(anchorTime(text, "2026-12-15")?.toISOString(), want, text);
  }
});

test("summer half minutes carry the BST offset", () => {
  assert.equal(anchorTime("14:59½", "2026-07-15").toISOString(), "2026-07-15T13:59:30.000Z");
});

test("a half minute just after midnight still belongs to the end of the railway day", () => {
  const at = anchorTime("00:30½", "2026-12-15");
  assert.equal(adjustScheduledInstantForRailwayOvernight(at, "00:30½").toISOString(), "2026-12-16T00:30:30.000Z");
});

test("the timetable's H suffix becomes a half minute that reads back", () => {
  assert.equal(parseCifTime("1459H"), "14:59½");
  assert.deepEqual(parseClock(parseCifTime("1459H")), { hh: 14, mm: 59, ss: 30 });
});

test("a board time with a part minute or seconds means that minute", () => {
  for (const text of ["14:59", "14:59½", "14:59:30", "1459"]) assert.equal(parseAtParam(text), "14:59", text);
});

test("nonsense is still rejected", () => {
  for (const text of ["", null, "24:00", "14:60", "14:59x", "½"]) assert.equal(parseClock(text), null, String(text));
});
