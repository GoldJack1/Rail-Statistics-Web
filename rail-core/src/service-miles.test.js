import test from "node:test";
import assert from "node:assert/strict";

import { alongPath, railMiles } from "./service-miles.js";

// 0.01 degrees of latitude is about 1,113 m.
const line = [0, 1, 2, 3, 4].map((i) => [52 + i * 0.01, -1]);
const at = (i) => ({ lat: 52 + i * 0.01, lng: -1 });

test("alongPath measures from the start of the line, walking forward", () => {
  const got = alongPath(line, [at(0), at(2), at(4)].map((p) => ({ ...p, off: 500 })));
  assert.equal(got[0], 0);
  assert.ok(Math.abs(got[1] - 2226) < 5);
  assert.ok(Math.abs(got[2] - 4453) < 5);
});

test("alongPath gives null for a place off the line", () => {
  assert.deepEqual(alongPath(line, [{ lat: 52.02, lng: -0.9, off: 400 }]), [null]);
});

test("railMiles measures every call, passes included, along the line the map draws", async () => {
  const calls = [
    { tiploc: "A", pass: false, platform: "1" },
    { tiploc: "B", pass: true },
    { tiploc: "C", pass: false },
    { tiploc: "D", pass: false },
  ];
  const where = { A: at(0), B: at(1), C: at(2), D: at(4) };
  let asked;
  const got = await railMiles(calls, (c) => where[c.tiploc], {
    toc: "TL",
    draw: async (body) => {
      asked = body;
      return { path: line };
    },
  });
  assert.equal(asked.toc, "TL");
  assert.deepEqual(asked.stops.map((s) => [s.index, s.calling, s.kind, s.platform]), [
    [0, true, "stop", "1"],
    [1, false, "pass", ""],
    [2, true, "stop", ""],
    [3, true, "stop", ""],
  ]);
  assert.equal(got[0].cum_m, 0);
  assert.equal(got[0].leg_m, null);
  assert.ok(Math.abs(got[1].cum_m - 1113) < 5);
  assert.ok(Math.abs(got[3].cum_m - 4453) < 5);
  assert.ok(Math.abs(got[3].leg_m - 2226) < 5);
});

test("railMiles is null when no line can be drawn, or it is still being drawn", async () => {
  const calls = [{ tiploc: "X1" }, { tiploc: "X2" }];
  const where = (c) => (c.tiploc === "X1" ? at(0) : at(3));
  assert.equal(await railMiles(calls, where, { draw: async () => ({ path: null }) }), null);
  assert.equal(await railMiles(calls, where, { draw: async () => ({ path: line, pending: true }) }), null);
});

test("a continental stop is placed from the Eurostar table, not the UK file", async () => {
  const calls = [
    { tiploc: "STPANCI", pass: false },
    { tiploc: "PARISND", crs: "PBN", pass: false },
  ];
  let asked;
  const path = [[51.53253, -0.1269], [50.63783, 3.07689], [48.8805227, 2.3547846]];
  const got = await railMiles(calls, (c) => (c.tiploc === "STPANCI" ? { lat: 51.53253, lng: -0.1269 } : { lat: 51.07, lng: 1.39 }), {
    draw: async (body) => {
      asked = body;
      return { path };
    },
  });
  assert.equal(asked.stops[1].lat, 48.8805227);
  assert.ok(got[1].cum_m > 400_000 && got[1].cum_m < 600_000, String(got[1].cum_m));
});

test("a point that cannot be placed has no mileage rather than the previous one", async () => {
  const calls = [{ tiploc: "A" }, { tiploc: "SIGNAL", pass: true }, { tiploc: "C" }];
  const where = { A: at(0), C: at(2) };
  const got = await railMiles(calls, (c) => where[c.tiploc], { draw: async () => ({ path: line }) });
  assert.equal(got[1].cum_m, null);
  assert.equal(got[1].leg_m, null);
  assert.ok(Math.abs(got[2].cum_m - 2226) < 5);
  assert.ok(Math.abs(got[2].leg_m - 2226) < 5);
});
