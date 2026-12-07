import assert from "node:assert/strict";
import test from "node:test";
import { applyPlatformRules, followBookedPoints, platformRailRoute, platformRouteWaypoints, readStops, serviceRoute, unbookedCallBearings } from "./service-route.js";

const stop = (index, lat, lng, more = {}) => ({
  index, lat, lng, tpl: `T${index}`, crs: null, calling: true, kind: "stop", cancelled: false, platform: null, path: null, line: null, ...more,
});
const stand = (lat, lng) => ({ lat, lng, ends: [[lat, lng], [lat, lng]], stand: [lat, lng] });
const P1 = stand(54.332818, -1.441544);
const P2 = stand(54.333232, -1.441844);

/** Thirsk, Northallerton, Darlington: a northbound call with no platform booked. */
const northbound = () => [
  stop(0, 54.2282, -1.3726, { platform: "1" }),
  stop(1, 54.3330789, -1.441275691, { crs: "NTR", tpl: "NLRTN" }),
  stop(2, 54.5204, -1.5473, { platform: "4" }),
];

/** A straight line through the points, about every 100 m. */
function straight(points) {
  const path = [];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const steps = Math.max(2, Math.round(Math.hypot((b[0] - a[0]) * 111_320, (b[1] - a[1]) * 65_000) / 100));
    for (let s = i === 1 ? 0 : 1; s <= steps; s++) path.push([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps]);
  }
  return path;
}

test("a request needs placed stops with whole indexes", () => {
  assert.equal(readStops({ stops: [stop(0, 54, -1)] }), null);
  assert.equal(readStops({ stops: [stop(0, 54, -1), stop(0, 55, -1)] }), null);
  assert.equal(readStops({ stops: [stop(0, 0, 0), stop(1, 55, -1)] }), null);
  assert.equal(readStops({ stops: [stop(1, 55, -1), stop(0, 54, -1)] })[0].index, 0);
});

test("a rule books its platform only where the service matches", () => {
  const rules = [{ id: "morley-west", at: ["MLY"], direction: "west", platform: "2", replace: ["", "1"] }];
  const west = [stop(0, 53.79, -1.55), stop(1, 53.75, -1.59, { crs: "MLY" }), stop(2, 53.65, -1.78)];
  assert.equal(applyPlatformRules(west, "TP", rules)[1].platform, "2");
  const east = [stop(0, 53.65, -1.78), stop(1, 53.75, -1.59, { crs: "MLY" }), stop(2, 53.79, -1.55)];
  assert.equal(applyPlatformRules(east, "TP", rules)[1].platform, null);
  const other = [stop(0, 53.79, -1.55), stop(1, 53.75, -1.59, { crs: "MLY", platform: "3" }), stop(2, 53.65, -1.78)];
  assert.equal(applyPlatformRules(other, "TP", rules)[1].platform, "3");
});

test("only a call on the way with no platform gets a bearing", () => {
  const bearings = unbookedCallBearings(northbound());
  assert.deepEqual(Object.keys(bearings), ["1"]);
  assert.ok(bearings["1"] >= 330 && bearings["1"] <= 345);
});

test("a northbound call at Northallerton is routed through platform 2 and marked there", async () => {
  const asked = [];
  const routed = [];
  const drawn = await serviceRoute({ toc: "TP", stops: northbound() }, {
    rules: [],
    platforms: async (requests) => {
      asked.push(...requests);
      const left = requests.find((request) => request.platform.startsWith("left@"));
      return left ? { [left.id]: { ...P2, guess: true } } : {};
    },
    route: async (points) => {
      routed.push(points);
      return straight(points);
    },
  });
  assert.match(asked.find((request) => request.id === "1").platform, /^left@3[34]\d$/);
  assert.deepEqual(routed[0][1], [P2.lat, P2.lng]);
  assert.equal(drawn.complete, true);
  assert.deepEqual(drawn.marks["1"], [P2.lat, P2.lng]);
  assert.deepEqual(drawn.markers["1"], [P2.lat, P2.lng]);
  assert.equal(drawn.platforms["1"].guess, true);
  assert.ok(drawn.path.length > 10);
});

test("a rule's platform is reported and looked up", async () => {
  const asked = [];
  const drawn = await serviceRoute({ toc: "TP", stops: northbound() }, {
    rules: [{ id: "ntr", at: ["NTR"], platform: "2", replace: [""] }],
    platforms: async (requests) => {
      asked.push(...requests);
      return { 1: P2 };
    },
    route: async (points) => straight(points),
  });
  assert.equal(asked.find((request) => request.id === "1").platform, "2");
  assert.deepEqual(drawn.booked, { 1: "2" });
});

test("a platform far from its station is not used", async () => {
  const drawn = await serviceRoute({ stops: northbound() }, {
    rules: [],
    platforms: async () => ({ 1: stand(54.40, -1.44) }),
    route: async (points) => straight(points),
  });
  assert.deepEqual(drawn.platforms, {});
  assert.equal(drawn.marks["1"], undefined);
});

const viaAt = (lat, lng, platform) => ({
  lat: platform ? platform[0] : lat,
  lng: platform ? platform[1] : lng,
  loose: { lat, lng },
  call: true,
});

test("a booked platform is an exact stop and a station with none is a soft one, asked for once", async () => {
  const calls = [];
  const vias = [viaAt(53.8, -1.5), viaAt(53.85, -1.45, [53.8501, -1.4502]), viaAt(53.9, -1.4)];
  const drawn = await platformRailRoute(vias, async (points) => {
    calls.push(points);
    return straight(points);
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].map((p) => p[2]?.flex === true), [true, false, true]);
  assert.deepEqual(calls[0][1], [53.8501, -1.4502]);
  assert.equal(drawn.complete, true);
});

test("when the platforms cannot be joined, the stations alone are tried as soft stops", async () => {
  const calls = [];
  const vias = [viaAt(53.8, -1.5), viaAt(53.85, -1.45, [53.8501, -1.4502]), viaAt(53.9, -1.4)];
  const drawn = await platformRailRoute(vias, async (points) => {
    calls.push(points);
    return points.some((p) => !p[2]?.flex) ? null : straight(points);
  });
  assert.equal(calls.length, 2);
  assert.ok(calls[1].every((p) => p[2]?.flex === true));
  assert.deepEqual(calls[1][1].slice(0, 2), [53.85, -1.45]);
  assert.ok(drawn.path);
});

test("a service whose line cannot be drawn has no path", async () => {
  const vias = [viaAt(53.8, -1.5), viaAt(53.9, -1.4)];
  assert.equal((await platformRailRoute(vias, async () => null)).path, null);
  assert.equal((await platformRailRoute([viaAt(53.8, -1.5)], async () => [])).path, null);
});

test("the line is routed only through the stations the service calls at", () => {
  const mapped = [
    stop(0, 53.8, -1.5),
    stop(1, 53.82, -1.49, { kind: "pass", calling: false }),
    stop(2, 53.84, -1.48, { kind: "pass", calling: false, platform: "2" }),
    stop(3, 53.86, -1.47, { kind: "junction", calling: false }),
    stop(4, 53.9, -1.45),
  ];
  const vias = platformRouteWaypoints(mapped, {}, {});
  assert.deepEqual(vias.map((via) => via.index), [0, 4]);
});

test("a pass the feed books a found platform is routed through, between the timing points either side of it", async () => {
  const mapped = [
    stop(0, 53.8, -1.5),
    stop(1, 53.83, -1.485, { kind: "junction", calling: false }),
    stop(2, 53.84, -1.48, { kind: "pass", calling: false, platform: "2" }),
    stop(3, 53.85, -1.475, { kind: "junction", calling: false }),
    stop(4, 53.86, -1.47, { kind: "pass", calling: false, platform: "1" }),
    stop(5, 53.99, -1.4),
  ];
  // Only the pass whose platform was found is a point, with the junctions beside it so the train runs through the
  // right way. The other pass has no platform found, and its neighbours are left to the router.
  const vias = platformRouteWaypoints(mapped, { 2: { lat: 53.8401, lng: -1.4801 } }, {});
  assert.deepEqual(vias.map((via) => via.index), [0, 1, 2, 3, 5]);
  assert.deepEqual(vias.map((via) => Boolean(via.gate)), [false, true, false, true, false]);
  assert.equal(vias[2].pass, true);
  const asked = [];
  await platformRailRoute(vias, async (points) => {
    asked.push(points);
    return points.map((p) => [p[0], p[1]]);
  });
  assert.deepEqual(asked[0][1][2], { gate: true });
  assert.deepEqual(asked[0][2], [53.8401, -1.4801, { pass: true }]);
});

test("a part-cancelled service draws the cancelled start or end from the call that runs, not a cancelled call between two that run", async () => {
  const stops = [
    stop(0, 53.8, -1.5),
    stop(1, 53.82, -1.49),
    stop(2, 53.86, -1.47, { cancelled: true }),
    stop(3, 53.9, -1.45, { cancelled: true }),
  ];
  const answer = await serviceRoute({ stops }, { platforms: async () => ({}), rules: [], route: async (points) => straight(points) });
  assert.equal(answer.cancelledPaths.length, 1);
  assert.deepEqual(answer.cancelledPaths[0][0], [53.82, -1.49]);
  assert.deepEqual(answer.cancelledPaths[0].at(-1), [53.9, -1.45]);
  // When the track cannot be followed, the cancelled stretch is a straight line through its stops.
  const noTrack = await serviceRoute({ stops }, { platforms: async () => ({}), rules: [], route: async (points) => (points.length === 2 && points[0][0] === 53.8 ? straight(points) : null) });
  assert.equal(noTrack.cancelledPaths.length, 1);
  assert.deepEqual(noTrack.cancelledPaths[0], [[53.82, -1.49], [53.86, -1.47], [53.9, -1.45]]);
  const between = [
    stop(0, 53.8, -1.5),
    stop(1, 53.84, -1.48, { cancelled: true }),
    stop(2, 53.9, -1.45),
  ];
  const skipped = await serviceRoute({ stops: between }, { platforms: async () => ({}), rules: [], route: async (points) => straight(points) });
  assert.deepEqual(skipped.cancelledPaths, []);
});

test("when the junctions beside a pass platform leave no way through, the line is drawn without them, then without the pass", async () => {
  const mapped = [
    stop(0, 53.8, -1.5),
    stop(1, 53.83, -1.485, { kind: "junction", calling: false }),
    stop(2, 53.84, -1.48, { kind: "pass", calling: false, platform: "2" }),
    stop(3, 53.85, -1.475, { kind: "junction", calling: false }),
    stop(4, 53.9, -1.45),
  ];
  const vias = platformRouteWaypoints(mapped, { 2: { lat: 53.8401, lng: -1.4801 } }, {});
  assert.equal(vias.length, 5);
  const asked = [];
  const answer = await platformRailRoute(vias, async (points) => {
    asked.push(points.length);
    return points.length === 3 ? points.map((p) => [p[0], p[1]]) : null;
  });
  assert.deepEqual(asked, [5, 3]);
  assert.equal(answer.path.length, 3);
  const none = await platformRailRoute(vias, async (points) => (points.length === 2 ? [[1, 1], [2, 2]] : null));
  assert.equal(none.path.length, 2);
});

test("a service is routed through its calls alone, in one request", async () => {
  const stops = [
    stop(0, 53.8, -1.5),
    stop(1, 53.82, -1.49, { kind: "pass", calling: false }),
    stop(2, 53.86, -1.47, { kind: "junction", calling: false }),
    stop(3, 53.9, -1.45),
  ];
  const asked = [];
  const answer = await serviceRoute({ stops }, {
    platforms: async () => ({}),
    rules: [],
    route: async (points) => {
      asked.push(points.length);
      return straight(points);
    },
  });
  assert.ok(answer.path);
  assert.deepEqual(asked, [2]);
});

test("a service cancelled outright keeps its planned stops, and only a stop cancelled on one that runs is left off", () => {
  const cancelled = (index, lat, lng) => ({ ...stop(index, lat, lng), cancelled: true });
  const whole = readStops({ stops: [cancelled(0, 54, -1), cancelled(1, 54.1, -1)] });
  assert.deepEqual(whole.map((s) => s.cancelled), [false, false]);
  const partly = readStops({ stops: [stop(0, 54, -1), cancelled(1, 54.1, -1)] });
  assert.deepEqual(partly.map((s) => s.cancelled), [false, true]);
});

test("a line that misses a booked junction is asked for again through it", async () => {
  const at = (index, lat, lng, calling) => ({ index, lat, lng, tpl: `T${index}`, calling, kind: calling ? "stop" : "junction", cancelled: false });
  const mapped = [at(0, 53.0, -1.0, true), at(1, 53.05, -0.9, false), at(2, 53.1, -1.0, true)];
  const vias = [0, 2].map((i) => ({ ...mapped[i], loose: { lat: mapped[i].lat, lng: mapped[i].lng } }));
  const direct = [[53.0, -1.0], [53.1, -1.0]];
  const route = async (points) => points.map(([lat, lng]) => [lat, lng]);
  assert.deepEqual(await followBookedPoints(mapped, vias, direct, route), [[53.0, -1.0], [53.05, -0.9], [53.1, -1.0]]);
  // A way round far longer than the timetabled one is not used.
  const longWay = async () => [[53.0, -1.0], [53.05, -0.9], [54.0, -0.9], [53.1, -1.0]];
  assert.deepEqual(await followBookedPoints(mapped, vias, direct, longWay), direct);
  // A line that already passes the junction is left alone.
  const near = [[53.0, -1.0], [53.05, -0.901], [53.1, -1.0]];
  assert.equal(await followBookedPoints(mapped, vias, near, () => assert.fail("not asked again")), near);
});
