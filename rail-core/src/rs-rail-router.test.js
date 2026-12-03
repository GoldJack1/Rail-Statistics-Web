import assert from "node:assert/strict";
import test from "node:test";
import { RailGraph } from "./rs-rail-router/graph.js";
import { addSides, buildRailGraph, decodeOpl, parseOplLine, parseOplTags } from "./rs-rail-router/ingest.js";
import { parseRsRailRouteRequest } from "./rs-rail-router/rs-rail-route.js";
import { readFilters } from "./rs-rail-router/profile.js";
import { RSRailRouter } from "./rs-rail-router/router.js";
import { runsOnLeft } from "./rs-rail-router/sides.js";
import { classifyWay, ELECTRIFIED, FLAG, parseSpeedKph } from "./rs-rail-router/way-attributes.js";

// ── a small network, laid out in metres east (x) and north (y) of one place ─────────────────────────────

const LAT0 = 53;
const LNG0 = -1;
const M_PER_DEG = 111_320;
const at = (x, y) => [LAT0 + y / M_PER_DEG, LNG0 + x / (M_PER_DEG * Math.cos((LAT0 * Math.PI) / 180))];

const nodes = new Map(
  Object.entries({
    1: at(0, 0), // west end of the main line
    2: at(2000, 0),
    3: at(4000, 0), // the junction
    4: at(6000, 0),
    5: at(8000, 0), // east end of the main line
    6: at(4000, 800), // the fast line's far point
    7: at(7000, 1400), // end of the north-east branch
    8: at(7000, -1400), // end of the south-east branch
    9: at(2000, -300), // end of a siding
  }).map(([id, point]) => [Number(id), point]),
);

const rail = { railway: "rail", maxspeed: "100", electrified: "contact_line", voltage: "25000", frequency: "50", gauge: "1435" };
const ways = [
  { id: 101, tags: { ...rail }, refs: [1, 2, 3, 4, 5] },
  { id: 102, tags: { ...rail, electrified: "no", voltage: "", frequency: "" }, refs: [3, 7] },
  { id: 103, tags: { ...rail, voltage: "750", frequency: "0" }, refs: [3, 8] },
  { id: 104, tags: { ...rail, maxspeed: "200", highspeed: "yes" }, refs: [1, 6, 5] },
  { id: 105, tags: { ...rail, service: "siding" }, refs: [2, 9] },
];

function network() {
  return new RailGraph(buildRailGraph(ways, (id) => nodes.get(id)));
}

const route = (graph, points, extra = {}) =>
  new RSRailRouter(graph).route({ points, modes: points.map(() => "soft"), profile: "train", ...extra });

// ── reading OpenStreetMap ───────────────────────────────────────────────────────────────────────────────

test("OPL text decodes escapes and tags", () => {
  assert.equal(decodeOpl("45%20%mph"), "45 mph");
  assert.deepEqual(parseOplTags("railway=rail,maxspeed=45%20%mph,name=A%2c%B"), {
    railway: "rail",
    maxspeed: "45 mph",
    name: "A,B",
  });
  assert.deepEqual(parseOplTags(""), {});
});

test("an OPL way and node line read as a way and a node", () => {
  assert.deepEqual(parseOplLine("n104511 T x0.1318931 y52.1696253"), { type: "n", id: 104511, lat: 52.1696253, lng: 0.1318931 });
  const way = parseOplLine("w740 Trailway=rail,electrified=contact_line Nn762007316,n653049,n1611739780");
  assert.equal(way.type, "w");
  assert.equal(way.id, 740);
  assert.deepEqual(way.tags, { railway: "rail", electrified: "contact_line" });
  assert.deepEqual(way.refs, [762007316, 653049, 1611739780]);
  assert.equal(parseOplLine("r1 Mw1@"), null);
});

test("speeds read in km/h and mph, and words mean not stated", () => {
  assert.equal(parseSpeedKph("100"), 100);
  assert.equal(parseSpeedKph("45 mph"), 72);
  assert.equal(parseSpeedKph("125 km/h"), 125);
  assert.equal(parseSpeedKph("50;70"), 50);
  assert.equal(parseSpeedKph("signals"), 0);
  assert.equal(parseSpeedKph(undefined), 0);
});

test("a way becomes its kind, power, gauge and flags", () => {
  const a = classifyWay({ railway: "rail", maxspeed: "125 mph", electrified: "contact_line", voltage: "25000", frequency: "50", gauge: "1435", highspeed: "yes", tunnel: "yes" });
  assert.equal(a.speed, 201);
  assert.equal(a.elec, ELECTRIFIED.contact_line);
  assert.equal(a.volt, 25000);
  assert.equal(a.freq, 500);
  assert.equal(a.gauge, 1435);
  assert.ok(a.flags & FLAG.HIGHSPEED);
  assert.ok(a.flags & FLAG.TUNNEL);
  assert.ok(classifyWay({ railway: "rail", service: "siding" }).flags & FLAG.SERVICE);
  assert.ok(classifyWay({ railway: "rail", service: "crossover" }).flags & FLAG.CROSSOVER);
  assert.ok(!(classifyWay({ railway: "rail", service: "crossover" }).flags & FLAG.SERVICE));
  assert.equal(classifyWay({ railway: "rail", disused: "yes" }), null);
  assert.equal(classifyWay({ railway: "platform" }), null);
});

test("ways are split into edges where they share a node", () => {
  const graph = buildRailGraph(ways, (id) => nodes.get(id));
  // Way 101 is cut where it meets the siding (node 2) and the branches (node 3): 1-2, 2-3 and 3-5.
  // The two branches, the fast line (it passes node 6 alone) and the siding are one edge each.
  assert.equal(graph.counts.edges, 3 + 1 + 1 + 1 + 1);
  // Nodes 1, 2, 3, 5, 7, 8 and 9 are junctions. Nodes 4 and 6 only lie along an edge.
  assert.equal(graph.counts.junctions, 7);
});

// ── the router ──────────────────────────────────────────────────────────────────────────────────────────

test("a route runs along the track between two stops", () => {
  const graph = network();
  const result = route(graph, [at(100, 0), at(1900, 0)]);
  assert.ok(!result.error, result.error);
  assert.ok(Math.abs(result.distanceM - 1800) < 5, `distance ${result.distanceM}`);
  // 1800 m at the way's 100 km/h is 64.8 seconds.
  assert.ok(Math.abs(result.durationS - 64.8) < 1, `duration ${result.durationS}`);
  assert.equal(result.legs, 1);
  assert.deepEqual(result.coordinates[0].map((n) => Math.round(n * 1e5)), at(100, 0).map((n) => Math.round(n * 1e5)));
});

test("the quickest line is taken, and a filter can close it", () => {
  const graph = network();
  const ends = [at(0, 0), at(8000, 0)];
  const fast = route(graph, ends);
  const slow = route(graph, ends, { filters: { avoidHighspeed: true } });
  // The fast line is a little longer and twice the speed.
  assert.ok(fast.distanceM > slow.distanceM, `${fast.distanceM} vs ${slow.distanceM}`);
  assert.ok(fast.durationS < slow.durationS);
  assert.ok(Math.abs(slow.distanceM - 8000) < 5);
  assert.deepEqual(new Set(fast.details.max_speed.map(([, , v]) => v)), new Set([200]));
  assert.deepEqual(new Set(slow.details.max_speed.map(([, , v]) => v)), new Set([100]));
});

test("a top speed slows the whole line", () => {
  const graph = network();
  const free = route(graph, [at(0, 0), at(8000, 0)], { filters: { avoidHighspeed: true } });
  const capped = route(graph, [at(0, 0), at(8000, 0)], { filters: { avoidHighspeed: true, maxSpeed: 50 } });
  assert.ok(Math.abs(capped.durationS - free.durationS * 2) < 2);
});

test("a train never turns back on itself at a junction", () => {
  const graph = network();
  // From one branch to the other at the junction needs a turn of 130 degrees.
  const result = route(graph, [at(7000, 1400), at(7000, -1400)]);
  assert.match(result.error, /No route between stop 1 and stop 2/);
  // But each branch joins the main line fine.
  assert.ok(!route(graph, [at(7000, 1400), at(2000, 0)]).error);
});

test("a soft stop may be reversed at, an exact one may not", () => {
  const graph = network();
  const there = [at(3000, 0), at(1000, 0), at(3000, 0)];
  const soft = new RSRailRouter(graph).route({ points: there, modes: ["soft", "soft", "soft"], profile: "train" });
  assert.ok(!soft.error, soft.error);
  assert.ok(Math.abs(soft.distanceM - 4000) < 10, `distance ${soft.distanceM}`);
  // The cost of reversing steers the search. It is not journey time, so the time is just the running time.
  assert.ok(Math.abs(soft.durationS - 144) < 2, `duration ${soft.durationS}`);
  const hard = new RSRailRouter(graph).route({ points: there, modes: ["soft", "hard", "soft"], profile: "train" });
  assert.match(hard.error, /No route between stop 2 and stop 3/);
});

test("an exact stop that is a station may still be reversed at, when the request says so", () => {
  const graph = network();
  const there = [at(3000, 0), at(1000, 0), at(3000, 0)];
  const router = new RSRailRouter(graph);
  // Exact, and told it may reverse here: it turns back, as a train does at a platform it stops at.
  const turned = router.route({ points: there, modes: ["soft", "hard", "soft"], reverse: [false, true, false], profile: "train" });
  assert.ok(!turned.error, turned.error);
  assert.ok(Math.abs(turned.distanceM - 4000) < 10, `distance ${turned.distanceM}`);
  // Told it may not, or left out, it must go straight through, and there is no way to.
  assert.match(router.route({ points: there, modes: ["soft", "hard", "soft"], reverse: [false, false, false], profile: "train" }).error, /No route/);
  assert.match(router.route({ points: there, modes: ["soft", "hard", "soft"], profile: "train" }).error, /No route/);
  // A soft stop that is told not to reverse cannot either.
  assert.match(router.route({ points: there, modes: ["soft", "soft", "soft"], reverse: [false, false, false], profile: "train" }).error, /No route/);
});

test("an exact stop is passed straight through", () => {
  const graph = network();
  const through = new RSRailRouter(graph).route({
    points: [at(500, 0), at(2500, 0), at(5500, 0)],
    modes: ["soft", "hard", "soft"],
    profile: "train",
    filters: { avoidHighspeed: true },
  });
  assert.ok(!through.error, through.error);
  assert.ok(Math.abs(through.distanceM - 5000) < 10, `distance ${through.distanceM}`);
});

test("a stop is put on the nearest track, and reported where it landed", () => {
  const graph = network();
  const result = route(graph, [at(1000, 30), at(3000, -20)], { filters: { avoidHighspeed: true } });
  assert.ok(!result.error, result.error);
  assert.ok(Math.abs(result.snapped[0][0] - at(1000, 0)[0]) < 2e-5, "first stop sits on the main line");
  assert.ok(Math.abs(result.snapped[1][0] - at(3000, 0)[0]) < 2e-5, "last stop sits on the main line");
  assert.ok(Math.abs(result.distanceM - 2000) < 5);
});

test("a stop with no track near it is an error that names it", () => {
  const graph = network();
  const result = route(graph, [at(1000, 0), at(1000, 20000)]);
  assert.match(result.error, /No track within 1500 m of stop 2/);
});

test("details cover the whole line and say what each stretch is", () => {
  const graph = network();
  const result = route(graph, [at(2500, 0), at(6500, 0)], { filters: { avoidHighspeed: true } });
  const last = result.coordinates.length - 1;
  for (const key of ["electrified", "max_speed", "road_environment", "railway", "distance", "time"]) {
    const ranges = result.details[key];
    assert.equal(ranges[0][0], 0, `${key} starts at the first point`);
    assert.equal(ranges[ranges.length - 1][1], last, `${key} ends at the last point`);
    for (let i = 1; i < ranges.length; i++) assert.equal(ranges[i][0], ranges[i - 1][1], `${key} has no gap`);
  }
  assert.deepEqual([...new Set(result.details.electrified.map(([, , v]) => v))], ["contact_line"]);
  const metres = result.details.distance.reduce((sum, [, , v]) => sum + v, 0);
  assert.ok(Math.abs(metres - result.distanceM) < 0.01);
  const seconds = result.details.time.reduce((sum, [, , v]) => sum + v, 0);
  assert.ok(Math.abs(seconds - result.durationS) < 0.01);
});

test("electrification changes along a route are reported as separate stretches", () => {
  const graph = network();
  const result = route(graph, [at(2500, 0), at(7000, 1400)], { filters: { avoidHighspeed: true } });
  assert.ok(!result.error, result.error);
  const kinds = result.details.electrified.map(([, , v]) => v);
  assert.deepEqual(kinds, ["contact_line", "no"]);
});

test("a power system keeps off track on another one, and stops that need it say so", () => {
  const graph = network();
  // The south-east branch is 750 V. With only 25 kV allowed it is closed, and its end has no track that fits.
  const result = route(graph, [at(1000, 0), at(7000, -1400)], { filters: { power: ["25kv"] } });
  assert.match(result.error, /track that fits the filters within 300 m of stop 2/);
  // Allowed as well as 25 kV, it is open.
  assert.ok(!route(graph, [at(1000, 0), at(7000, -1400)], { filters: { power: ["25kv", "750v"] } }).error);
});

test("a profile with no track of its kind says so", () => {
  const graph = network();
  assert.match(route(graph, [at(1000, 0), at(2000, 0)], { profile: "tram" }).error, /No track of that kind/);
});

// ── requests ────────────────────────────────────────────────────────────────────────────────────────────

test("requests are checked before the router runs", () => {
  assert.ok(parseRsRailRouteRequest({ points: [[53, -1], [54, -2]] }).request);
  assert.match(parseRsRailRouteRequest({ points: [[53, -1]] }).error, /points must be/);
  assert.match(parseRsRailRouteRequest({ points: [[53, -1], [999, 0]] }).error, /in range/);
  assert.match(parseRsRailRouteRequest({ points: [[53, -1], [54, -2]], modes: ["soft"] }).error, /modes/);
  assert.match(parseRsRailRouteRequest({ points: [[53, -1], [54, -2]], profile: "bus" }).error, /profile/);
  const ok = parseRsRailRouteRequest({ points: [[53, -1], [54, -2]], modes: ["SOFT", "hard"], filters: { maxSpeed: 90, power: ["25kv", "nope"], gauge: "1435" } });
  assert.deepEqual(ok.request.modes, ["soft", "hard"]);
  assert.deepEqual(ok.request.filters, { avoidHighspeed: false, maxSpeed: 90, electrifiedOnly: false, power: ["25kv"], gauge: "1435" });
});

test("reverse is checked, and kept when it is right", () => {
  const points = [[53, -1], [54, -2], [55, -3]];
  assert.deepEqual(parseRsRailRouteRequest({ points, reverse: [false, true, false] }).request.reverse, [false, true, false]);
  assert.equal(parseRsRailRouteRequest({ points }).request.reverse, undefined);
  assert.match(parseRsRailRouteRequest({ points, reverse: [true] }).error, /reverse must be/);
  assert.match(parseRsRailRouteRequest({ points, reverse: ["yes", "no", "no"] }).error, /reverse must be/);
  assert.match(parseRsRailRouteRequest({ points, reverse: "no" }).error, /reverse must be/);
});

test("filters ignore what they do not know", () => {
  assert.deepEqual(readFilters({ maxSpeed: 5000, gauge: "7", power: "25kv", avoidHighspeed: "yes" }), {
    avoidHighspeed: false,
    maxSpeed: 0,
    electrifiedOnly: false,
    power: [],
    gauge: "",
  });
});

// ── left-hand running ───────────────────────────────────────────────────────────────────────────────────

// A double track, each track drawn in the way its trains run: the north track eastbound and the south track
// westbound, as trains run on the left. Two crossovers join them: south to north at x=500 and back at x=2500.
function doubleTrack() {
  const points = new Map(
    Object.entries({
      311: at(0, 4),
      312: at(700, 4),
      313: at(1500, 4),
      314: at(2500, 4),
      315: at(3000, 4),
      321: at(3000, -4),
      322: at(2700, -4),
      323: at(1500, -4),
      324: at(500, -4),
      325: at(0, -4),
    }).map(([id, point]) => [Number(id), point]),
  );
  const track = { railway: "rail", maxspeed: "100", electrified: "contact_line" };
  const double = [
    { id: 201, tags: track, refs: [311, 312, 313, 314, 315] },
    { id: 202, tags: track, refs: [321, 322, 323, 324, 325] },
    { id: 203, tags: { ...track, service: "crossover" }, refs: [324, 312] },
    { id: 204, tags: { ...track, service: "crossover" }, refs: [314, 322] },
  ];
  return new RailGraph(addSides(buildRailGraph(double, (id) => points.get(id))));
}

const NORTH_LAT = at(0, 4)[0];
const onNorth = (result) => result.coordinates.some(([lat, lng]) => Math.abs(lat - NORTH_LAT) < 1e-7 && lng > at(1000, 0)[1] && lng < at(2000, 0)[1]);

test("the side each track runs on is worked out from the tracks beside it", () => {
  const graph = doubleTrack();
  // Every edge of both tracks has the other beside it. The way each is drawn is the way its trains run, so going
  // forward is the correct side and going back is the right-hand track of the pair.
  for (let e = 0; e < graph.edgeCount; e++) {
    if (graph.flags[e] & FLAG.CROSSOVER) continue;
    assert.equal(graph.sideFwd[e], 0, `edge ${e} forward`);
    assert.ok(graph.sideBwd[e] > 200, `edge ${e} backward is ${graph.sideBwd[e]}`);
  }
  // A track on its own has no wrong side.
  const alone = new RailGraph(addSides(buildRailGraph([ways[0]], (id) => nodes.get(id))));
  assert.ok([...alone.sideFwd, ...alone.sideBwd].every((n) => n === 0));
});

test("only Great Britain is left-running: the continent has no wrong side", () => {
  assert.ok(runsOnLeft(51.5, -0.12), "London");
  assert.ok(runsOnLeft(51.13, 1.31), "Dover");
  assert.ok(runsOnLeft(50.82, -0.14), "Brighton");
  assert.ok(runsOnLeft(57.48, -4.22), "Inverness");
  assert.ok(!runsOnLeft(50.73, 1.61), "Boulogne");
  assert.ok(!runsOnLeft(50.96, 1.85), "Calais");
  assert.ok(!runsOnLeft(50.63, 3.07), "Lille");
  assert.ok(!runsOnLeft(50.85, 4.36), "Brussels");
  assert.ok(!runsOnLeft(52.38, 4.9), "Amsterdam");
});

test("a train keeps to the left-hand track, crossing to it when a crossover lets it", () => {
  const graph = doubleTrack();
  // Eastbound on the south track, which is the right-hand one, the route crosses to the north track at x=500, keeps to
  // it, and crosses back to finish on the south track.
  const eastbound = new RSRailRouter(graph).route({
    points: [at(100, -4), at(2900, -4)],
    modes: ["soft", "soft"],
    profile: "train",
  });
  assert.ok(!eastbound.error, eastbound.error);
  assert.ok(onNorth(eastbound), "eastbound runs on the north track in the middle");
  // Westbound it is already on the left-hand track, and stays on it.
  const westbound = new RSRailRouter(graph).route({
    points: [at(2900, -4), at(100, -4)],
    modes: ["soft", "soft"],
    profile: "train",
  });
  assert.ok(!westbound.error, westbound.error);
  assert.ok(!onNorth(westbound), "westbound stays on the south track");
  // The weight steers the route and is not journey time, so the time is just the running time over the distance.
  assert.ok(Math.abs(eastbound.durationS - (eastbound.distanceM / 1000 / 100) * 3600) < 2);
});

test("a route with no way to the left-hand track still runs on the right-hand one", () => {
  // Without crossovers there is nothing to cross to, so a train eastbound on the south track stays on it.
  const points = new Map(
    Object.entries({ 321: at(3000, -4), 322: at(1500, -4), 323: at(0, -4), 311: at(0, 4), 312: at(3000, 4) }).map(([id, p]) => [Number(id), p]),
  );
  const graph = new RailGraph(
    addSides(
      buildRailGraph(
        [
          { id: 1, tags: { railway: "rail", maxspeed: "100" }, refs: [321, 322, 323] },
          { id: 2, tags: { railway: "rail", maxspeed: "100" }, refs: [311, 312] },
        ],
        (id) => points.get(id),
      ),
    ),
  );
  const result = new RSRailRouter(graph).route({ points: [at(100, -4), at(2900, -4)], modes: ["soft", "soft"], profile: "train" });
  assert.ok(!result.error, result.error);
  assert.ok(Math.abs(result.distanceM - 2800) < 5, `distance ${result.distanceM}`);
});

test("a graph file of another version is refused with the way to fix it", () => {
  const built = buildRailGraph(ways, (id) => nodes.get(id));
  assert.throws(() => new RailGraph({ ...built, version: built.version - 1 }), /version 1 and this router reads version 2.*npm run build-rs-rail-graph/s);
  assert.throws(() => new RailGraph({ ...built, format: "something-else" }), /not an RSRailRouter graph file/);
  assert.throws(() => new RailGraph(null), /not an RSRailRouter graph file/);
});

// ── track ends that stop short of another track ─────────────────────────────────────────────────────────

/** A graph of ways laid out by `at`, for the join tests. */
function joinGraph(points, wayList) {
  const map = new Map(Object.entries(points).map(([id, p]) => [Number(id), p]));
  return new RailGraph(buildRailGraph(wayList, (id) => map.get(id)));
}
const route2 = (graph, from, to, mode = "soft") =>
  new RSRailRouter(graph).route({ points: [from, to], modes: [mode, mode], reverse: [false, false] });

test("a track that ends 2 m short of another is joined to it, so the router can go from one to the other", () => {
  const points = { 1: at(0, 0), 2: at(1000, 0), 3: at(2000, 0), 4: at(1000, -400), 5: at(1000, -2) };
  const graph = joinGraph(points, [
    { id: 1, tags: { ...rail }, refs: [1, 2, 3] },
    { id: 2, tags: { ...rail }, refs: [4, 5] },
  ]);
  // Without the join these two are separate: with it, the branch reaches the main line.
  const out = route2(graph, at(1000, -400), at(2000, 0));
  assert.ok(!out.error, out.error);
  assert.ok(out.distanceM > 1350 && out.distanceM < 1500, `got ${out.distanceM}`);
});

test("a track that ends 5 m short and points at another is joined, one that runs alongside is not", () => {
  const points = { 1: at(0, 0), 2: at(2000, 0), 3: at(1000, -400), 4: at(1000, -5), 5: at(0, -4.5), 6: at(1000, -4.5) };
  const pointing = joinGraph(points, [
    { id: 1, tags: { ...rail }, refs: [1, 2] },
    { id: 2, tags: { ...rail }, refs: [3, 4] },
  ]);
  assert.ok(!route2(pointing, at(1000, -400), at(2000, 0)).error, "an end pointing at the line is joined");

  // A second track 4.5 m beside the main line, ending 4.5 m from it but running parallel, is left alone.
  const beside = joinGraph(points, [
    { id: 1, tags: { ...rail }, refs: [1, 2] },
    { id: 2, tags: { ...rail }, refs: [5, 6] },
  ]);
  assert.ok(route2(beside, at(0, -4.5), at(2000, 0), "hard").error, "a track alongside is not joined");
});

test("two tracks that end 2 m apart, end to end, are joined", () => {
  const points = { 1: at(0, 0), 2: at(1000, 0), 3: at(1002, 0), 4: at(2000, 0) };
  const graph = joinGraph(points, [
    { id: 1, tags: { ...rail }, refs: [1, 2] },
    { id: 2, tags: { ...rail }, refs: [3, 4] },
  ]);
  const out = route2(graph, at(0, 0), at(2000, 0));
  assert.ok(!out.error, out.error);
});

test("an end far from every other track is a dead end and stays one", () => {
  const points = { 1: at(0, 0), 2: at(2000, 0), 3: at(1000, -400), 4: at(1000, -30) };
  const graph = joinGraph(points, [
    { id: 1, tags: { ...rail }, refs: [1, 2] },
    { id: 2, tags: { ...rail }, refs: [3, 4] },
  ]);
  assert.ok(route2(graph, at(1000, -400), at(2000, 0)).error);
});

// ── extracts that overlap ───────────────────────────────────────────────────────────────────────────────

test("a way that is in two extracts is read once", async () => {
  const { Readable } = await import("node:stream");
  const { readOpl } = await import("./rs-rail-router/ingest.js");
  const text = [
    "n1 x-1.5 y53.8",
    "n2 x-1.4 y53.8",
    "w10 Nn1,n2 Trailway=rail",
    // The same nodes and way again, as the next extract along carries them.
    "n1 x-1.5 y53.8",
    "n2 x-1.4 y53.8",
    "w10 Nn1,n2 Trailway=rail",
    "w11 Nn1,n2 Trailway=rail",
  ].join("\n");
  const { ways } = await readOpl(Readable.from([text]));
  assert.deepEqual(ways.map((w) => w.id), [10, 11]);
});
