import { test } from "node:test";
import assert from "node:assert/strict";
import { clockSpan, hold, release, inOrder, isTrain, radarPoints, radarTimeline, retime, topSpeed } from "./radar.js";
import { londonInstant } from "./calendar-day.js";

const YMD = "2026-12-10";
const at = (clock, ymd = YMD) => londonInstant(ymd, clock).getTime();
const place = (tiploc) => ({ A: [53, -1], B: [54, -1], C: [55, -1] })[tiploc] ?? null;
const call = (tiploc, extra) => ({ tiploc, cancelled: 0, delay_minutes: null, ...extra });
const journey = [
  call("A", { std: "10:00" }),
  call("B", { sta: "10:10", std: "10:12" }),
  call("C", { sta: "10:30" }),
];

test("a train between two points gets both ends of its leg", () => {
  const points = radarPoints(radarTimeline(journey, YMD), at("10:05"), place);
  assert.deepEqual(points[0], [at("10:00") / 1000, 53, -1, 1]);
  assert.deepEqual(points[1], [at("10:10") / 1000, 54, -1, 1]);
});

test("nothing before departure or after arrival", () => {
  const timeline = radarTimeline(journey, YMD);
  assert.equal(radarPoints(timeline, at("09:59"), place), null);
  assert.equal(radarPoints(timeline, at("10:30"), place), null);
});

test("a delay moves the booked times, and a report wins over them", () => {
  const late = journey.map((c) => ({ ...c, delay_minutes: 10 }));
  assert.equal(radarPoints(radarTimeline(late, YMD), at("10:05"), place), null);
  const reported = [call("A", { std: "10:00", atd: "10:03" }), journey[1], journey[2]];
  assert.equal(radarPoints(radarTimeline(reported, YMD), at("10:05"), place)[0][0], (at("10:03") + 30_000) / 1000);
});

test("the delay is worked out from the reported times", () => {
  const timeline = radarTimeline([call("A", { std: "23:55", atd: "00:07" }), call("B", { sta: "00:10" })], YMD);
  assert.equal(timeline[0].delay, 12);
  // The reported departure is to the minute, so it counts as the middle of it.
  assert.equal(timeline[1].arrive - timeline[0].depart, 15 * 60_000 - 30_000);
});

test("a journey over midnight carries on into the next day", () => {
  const night = [call("A", { std: "23:50" }), call("B", { sta: "00:10", std: "00:12" }), call("C", { sta: "00:30" })];
  const points = radarPoints(radarTimeline(night, YMD), at("00:00", "2026-12-11"), place);
  assert.equal(points[1][0], at("00:10", "2026-12-11") / 1000);
});

test("cancelled calls and unplaced points are skipped", () => {
  const calls = [journey[0], call("ZZ", { wtp: "10:04" }), { ...journey[1], cancelled: 1 }, journey[2]];
  const points = radarPoints(radarTimeline(calls, YMD), at("10:05"), place);
  assert.deepEqual(points.map((p) => p[1]), [53, 55]);
});

test("a journey's start and end are found from clocks in any order", () => {
  assert.deepEqual(clockSpan([700, 600, 650]), [600, 700]);
  assert.deepEqual(clockSpan([10, 1430, 30]), [1430, 1470]);
});

test("only journeys stored out of order need sorting", () => {
  assert.equal(inOrder([call("A", { std: "23:50" }), call("B", { sta: "00:10" })]), true);
  assert.equal(inOrder([call("A", { std: "10:00" }), call("B", { sta: "09:50" })]), false);
});

test("replacement buses and ferries are left out", () => {
  assert.equal(isTrain({ category: "OO", headcode: "2E68" }), true);
  assert.equal(isTrain({ category: "BS", headcode: "0B00" }), false);
  assert.equal(isTrain({ category: null, headcode: "0S00" }), false);
});

test("a retimed point moves the later ones, and a stop is not left early", () => {
  const timeline = radarTimeline(journey, YMD);
  retime(timeline, 1, at("10:14"));
  assert.equal(timeline[1].depart, at("10:14"));
  assert.equal(timeline[2].arrive, at("10:32"));
  const early = radarTimeline(journey, YMD);
  retime(early, 1, at("10:08"));
  assert.equal(early[1].arrive, at("10:08"));
  assert.equal(early[1].depart, at("10:12"));
  assert.equal(early[2].arrive, at("10:30"));
});

test("a formation is as fast as its slowest vehicle", () => {
  assert.equal(topSpeed('{"v":[{"maximumSpeedMph":125},{"maximumSpeedMph":100,"restrictiveMaximumSpeedMph":50}]}'), 100);
  assert.equal(topSpeed('{"v":[{"maximumSpeedMph":null}]}'), null);
  assert.equal(topSpeed(null), null);
});

const dwelling = [
  call("A", { std: "10:00", atd: "10:00" }),
  call("B", { sta: "10:10", std: "10:11", ata: "10:10" }),
  call("C", { sta: "10:30" }),
];

test("a train reported in and not out stays at the station past its departure time", () => {
  const timeline = radarTimeline(dwelling, YMD);
  const now = at("10:13");
  hold(timeline, now);
  assert.equal(timeline[1].depart, now + 60_000);
  const points = radarPoints(timeline, now, place);
  assert.deepEqual(points.slice(0, 2).map((p) => p[1]), [54, 54]);
  // The run to the next call takes as long as it did.
  assert.equal(timeline[2].arrive - timeline[1].depart, at("10:30") - at("10:11"));
});

test("no holding once it is reported out, or long after a missed report", () => {
  const gone = radarTimeline([dwelling[0], { ...dwelling[1], atd: "10:11" }, dwelling[2]], YMD);
  hold(gone, at("10:13"));
  assert.equal(gone[1].depart, at("10:11") + 30_000);
  const missed = radarTimeline(dwelling, YMD);
  hold(missed, at("10:40"));
  assert.equal(missed[1].depart, at("10:11"));
});

test("signalling does not move an arrival that has been reported", () => {
  const timeline = radarTimeline(dwelling, YMD);
  retime(timeline, 1, at("10:14"));
  assert.equal(timeline[1].arrive, at("10:10") + 30_000);
});

test("a reported time to the minute is taken as the middle of that minute", () => {
  const exact = radarTimeline([call("A", { std: "10:00", atd: "10:03:10" }), journey[1]], YMD);
  assert.equal(exact[0].depart, at("10:03") + 10_000);
});

test("a held train sets off when its departure is first seen, not from when it left", () => {
  const memory = new Map();
  const wait = radarTimeline(dwelling, YMD);
  release(wait, at("10:11:30"), "x", memory);
  hold(wait, at("10:11:30"));
  const out = radarTimeline([dwelling[0], { ...dwelling[1], atd: "10:11" }, dwelling[2]], YMD);
  const now = at("10:12:20");
  release(out, now, "x", memory);
  assert.equal(out[1].depart, now);
  assert.equal(out[2].arrive - out[1].depart, at("10:30") - at("10:11:30"));
  // Seen again later, it carries on from the same start rather than being set off afresh.
  const later = radarTimeline([dwelling[0], { ...dwelling[1], atd: "10:11" }, dwelling[2]], YMD);
  release(later, at("10:12:50"), "x", memory);
  assert.equal(later[1].depart, now);
});

test("a train first seen already gone is not delayed", () => {
  const out = radarTimeline([dwelling[0], { ...dwelling[1], atd: "10:11" }, dwelling[2]], YMD);
  release(out, at("10:12:20"), "y", new Map());
  assert.equal(out[1].depart, at("10:11:30"));
});
