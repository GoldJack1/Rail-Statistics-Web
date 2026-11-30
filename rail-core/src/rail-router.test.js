import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildNetwork, endHeading, gateCrossings, routeOnNetwork } from "./rail-router.js";
import { passengerRailFile } from "./rail-lines.js";

const lat = 53.8;
const apart = 0.00004; // about 4.5 m
const west = -1.5;
const east = -1.49;
const mid = -1.495;

function metres(path) {
  let m = 0;
  for (let i = 1; i < path.length; i++) m += Math.hypot((path[i][0] - path[i - 1][0]) * 111320, (path[i][1] - path[i - 1][1]) * 66000);
  return m;
}

// Two running lines 4.5 m apart, joined only by a crossover near the east end. Both lines run on past it.
const far = east + 0.001;
const crossover = () => [
  [[west, lat], [mid, lat], [east + 0.0004, lat], [far, lat]],
  [[west, lat + apart], [mid, lat + apart], [east, lat + apart], [far, lat + apart]],
  [[east - 0.0004, lat], [east, lat + apart]],
];

test("a train stays on its track and changes only at a crossover", () => {
  const net = buildNetwork(crossover());
  // The crossover starts on the lower line between two of its points: a T-junction, so it joins.
  const path = routeOnNetwork(net, [lat, west], [lat + apart, far]);
  assert.ok(path, "a route exists over the crossover");
  const lengthM = metres(path);
  assert.ok(lengthM > 700 && lengthM < 900, `it runs along, crosses at the junction and runs on: ${Math.round(lengthM)} m`);
  const at = (la, lo) => path.some((q) => Math.abs(q[0] - la) < 1e-6 && Math.abs(q[1] - lo) < 1e-6);
  assert.ok(at(lat, east - 0.0004) && at(lat + apart, east), "it goes by the two ends of the crossover");
});

test("a change of track that would need a reversal has no route", () => {
  const net = buildNetwork(crossover());
  // From the west end of the lower line to the west end of the upper: the crossover would send the train east.
  assert.equal(routeOnNetwork(net, [lat, west], [lat + apart, west]), null);
});

test("with no crossover the two lines are separate and there is no route between them", () => {
  const net = buildNetwork(crossover().slice(0, 2));
  assert.equal(routeOnNetwork(net, [lat, west], [lat + apart, far]), null);
});

test("a line ending a metre short of another is joined to it", () => {
  const main = [[west, lat], [east, lat]];
  const branch = [[mid, lat + 0.00005], [mid, lat + 0.000009]]; // ends about 1 m above the main line
  const net = buildNetwork([main, branch]);
  const path = routeOnNetwork(net, [lat + 0.00005, mid], [lat, west]);
  assert.ok(path, "the branch reaches the main line");
});

test("a train cannot turn sharply back on itself at a point", () => {
  // A Y: from the stem, either arm. Arm to arm would be a reversal.
  const stem = [[west, lat], [mid, lat]];
  const armUp = [[mid, lat], [east, lat + 0.0004]];
  const armDown = [[mid, lat], [east, lat - 0.0004]];
  const net = buildNetwork([stem, armUp, armDown]);
  assert.ok(routeOnNetwork(net, [lat, west], [lat + 0.0004, east]));
  assert.ok(routeOnNetwork(net, [lat, west], [lat - 0.0004, east]));
  assert.equal(routeOnNetwork(net, [lat + 0.0004, east - 0.0001], [lat - 0.0004, east - 0.0001]), null);
});

test("both points on the same piece of track route along it", () => {
  const net = buildNetwork([[[west, lat], [east, lat]]]);
  const path = routeOnNetwork(net, [lat, -1.498], [lat, -1.492]);
  assert.equal(path.length, 2);
  assert.ok(metres(path) > 300 && metres(path) < 500);
});

test("a point on the track beside is not used, but a relaxed retry may use it for an end", () => {
  const net = buildNetwork(crossover());
  // A start on the lower line and an end 4.5 m away on the upper line, west of any crossover: no route.
  assert.equal(routeOnNetwork(net, [lat, west], [lat + apart, mid]), null);
  // An end 9 m above the upper line is nearest the upper line only; the lower line is not an alternative.
  const above = routeOnNetwork(net, [lat, west], [lat + apart * 3, far], {});
  assert.ok(above, "it reaches the upper line past the crossover");
  // Relaxed, a point between the two lines may use the nearer one that can be reached.
  const between = routeOnNetwork(net, [lat, west], [lat + apart * 0.6, mid], { relaxed: true });
  assert.ok(between, "relaxed, the end finds a reachable track");
});

test("on the real network a long leg follows the track at close to the direct distance", { skip: !passengerRailFile() }, () => {
  const net = buildNetwork(JSON.parse(readFileSync(passengerRailFile(), "utf8")).lines);
  const leeds = [53.7954, -1.5473];
  const doncaster = [53.5229, -1.1397];
  const path = routeOnNetwork(net, doncaster, leeds);
  assert.ok(path, "Doncaster to Leeds has a route");
  const direct = Math.hypot((leeds[0] - doncaster[0]) * 111320, (leeds[1] - doncaster[1]) * 66000);
  assert.ok(metres(path) < direct * 1.5, "and it is not far longer than the direct distance");
});

test("a gate across the tracks is found on every track that crosses it", () => {
  const net = buildNetwork(crossover());
  const gate = [[lat - 0.00002, mid + 0.00001], [lat + apart + 0.00002, mid + 0.00001]];
  const found = gateCrossings(net, gate);
  assert.equal(found.length, 2, "both running lines cross it");
  assert.ok(found.some((f) => Math.abs(f.point[0] - lat) < 1e-6));
  assert.ok(found.some((f) => Math.abs(f.point[0] - (lat + apart)) < 1e-6));
});

test("a leg that starts heading east does not turn back west", () => {
  const net = buildNetwork([[[west, lat], [mid, lat], [east, lat]]]);
  const start = [lat, mid];
  assert.ok(routeOnNetwork(net, start, [lat, west]), "without a heading it may go either way");
  assert.equal(routeOnNetwork(net, start, [lat, west], { heading: 0 }), null, "heading east, it cannot reach the west");
  assert.ok(routeOnNetwork(net, start, [lat, east], { heading: 0 }));
  const going = routeOnNetwork(net, [lat, west], start);
  assert.ok(Math.abs(endHeading(going)) < 0.1, "a path heading east ends heading east");
});

test("a train stays on its own track round a curve instead of cutting the inside by crossing over and back", () => {
  const innerLat = lat;
  const outerLat = lat + apart;
  const bump = 0.0008; // the outer track bows out about 90 m, so the inside is the shorter way round
  // Going east, a train on the outer track can cross to the inner one at the start of the bow and back at the end.
  const inner = [[west, innerLat], [-1.497, innerLat], [-1.4928, innerLat], [east, innerLat]];
  const outer = [[west, outerLat], [-1.4972, outerLat], [mid, outerLat + bump], [-1.4926, outerLat], [east, outerLat]];
  const crossA = [[-1.4972, outerLat], [-1.497, innerLat]];
  const crossB = [[-1.4928, innerLat], [-1.4926, outerLat]];
  const net = buildNetwork([inner, outer, crossA, crossB]);
  const path = routeOnNetwork(net, [outerLat, west], [outerLat, east]);
  assert.ok(path, "a route exists");
  assert.ok(path.some(([la, lo]) => Math.abs(la - (outerLat + bump)) < 1e-6 && Math.abs(lo - mid) < 1e-6), "it follows the outer track round the bow");
  // Starting on the inner track and ending on the outer one has to cross over, so that is still possible.
  assert.ok(routeOnNetwork(net, [innerLat, west], [outerLat, east]));
});

// Two tracks about 4.5 m apart and 2.6 km long, with a crossover at each end. Going east, the north one is on the left.
function pair() {
  const far = -1.46;
  const south = [[-1.5, lat], [-1.4985, lat], [-1.4615, lat], [far, lat]];
  const north = [[-1.5, lat + apart], [-1.4982, lat + apart], [-1.4618, lat + apart], [-1.4615, lat + apart], [far, lat + apart]];
  const xover1 = [[-1.4985, lat], [-1.4982, lat + apart]];
  const xover2 = [[-1.4618, lat + apart], [-1.4615, lat]];
  return [south, north, xover1, xover2];
}

test("trains run on the left: a train on the right-hand track crosses to the left-hand one when it can", () => {
  const net = buildNetwork(pair());
  const path = routeOnNetwork(net, [lat, -1.5], [lat, -1.46]);
  assert.ok(path, "a route exists");
  assert.ok(path.some(([la, lo]) => Math.abs(la - (lat + apart)) < 1e-6 && Math.abs(lo + 1.4982) < 1e-6), "it crosses to the north track, on the left");
  assert.ok(path.some(([la, lo]) => Math.abs(la - (lat + apart)) < 1e-6 && Math.abs(lo + 1.4618) < 1e-6), "and runs along it before crossing back");
  const stays = routeOnNetwork(net, [lat + apart, -1.5], [lat + apart, -1.46]);
  assert.ok(stays.every(([la]) => la > lat + apart * 0.9), "a train already on the left-hand track stays on it");
});

test("a train changes track as late as it can, not at the first crossover", () => {
  // Two tracks 40 m apart, so neither is the right-hand one of a pair, with a crossover at each end of the stretch.
  const gap = 0.00036;
  // The top track bows out a little between the crossovers, so crossing at the first one is a few metres shorter.
  const top = [[-1.5, lat + gap], [-1.4972, lat + gap], [-1.495, lat + gap + 0.00021], [-1.493, lat + gap], [-1.49, lat + gap]];
  const bottom = [[-1.5, lat], [-1.497, lat], [-1.4928, lat], [-1.49, lat]];
  const early = [[-1.4972, lat + gap], [-1.497, lat]];
  const late = [[-1.493, lat + gap], [-1.4928, lat]];
  const net = buildNetwork([top, bottom, early, late]);
  const path = routeOnNetwork(net, [lat + gap, -1.5], [lat, -1.49]);
  assert.ok(path, "a route exists");
  assert.ok(path.some(([la, lo]) => Math.abs(la - lat) < 1e-6 && Math.abs(lo + 1.4928) < 1e-6), "it crosses at the later crossover");
  assert.ok(!path.some(([la, lo]) => Math.abs(la - lat) < 1e-6 && Math.abs(lo + 1.497) < 1e-6), "and does not use the earlier one");
});
