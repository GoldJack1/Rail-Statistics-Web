import assert from "node:assert/strict";
import test from "node:test";
import { buildRailGraph, routeOnGraph } from "./passenger-rail-graph.js";
import { ownRailRoute } from "./service-route.js";

// Two tracks 9 m apart that never touch, joined by a connector at the east end only.
const lat = 53.8;
const apart = 0.00008;
const west = -1.5;
const east = -1.49;
const lines = [
  [[west, lat], [-1.495, lat], [east, lat]],
  [[west, lat + apart], [-1.495, lat + apart], [east, lat + apart]],
  [[east, lat], [east, lat + apart]],
];

function length(path) {
  let m = 0;
  for (let i = 1; i < path.length; i++) m += Math.hypot((path[i][1] - path[i - 1][1]) * 66000, (path[i][0] - path[i - 1][0]) * 111320);
  return m;
}

test("by default a route steps between parallel tracks anywhere", () => {
  const graph = buildRailGraph(lines);
  const path = routeOnGraph(graph, { lat, lng: west }, { lat: lat + apart, lng: west });
  assert.ok(path);
  assert.ok(length(path) < 200, "it steps across beside the start");
});

test("with stepAcross off a route changes track only at the junction", () => {
  const graph = buildRailGraph(lines, { stepAcross: false });
  const path = routeOnGraph(graph, { lat, lng: west }, { lat: lat + apart, lng: west });
  assert.ok(path);
  assert.ok(length(path) > 1200, "it has to run east to the connector and back");
  assert.ok(path.some(([, lng]) => lng > east - 0.0005), "it reaches the junction at the east end");
});

test("an own route is refused when a leg is missing or goes the long way round", async () => {
  const a = [53.8, -1.5];
  const b = [53.8, -1.49];
  const straight = [[53.8, -1.5], [53.8, -1.495], [53.8, -1.49]];
  assert.ok(await ownRailRoute([a, b], async () => straight));
  assert.equal(await ownRailRoute([a, b], async () => null), null);
  const roundAbout = [[53.8, -1.5], [53.85, -1.5], [53.85, -1.49], [53.8, -1.49]];
  assert.equal(await ownRailRoute([a, b], async () => roundAbout), null);
  assert.equal((await ownRailRoute([a, b, a], async (p, q) => [p, q])).length, 3);
});

test("fine cells keep two tracks 4 m apart as two tracks and keep a curve's points", () => {
  const near = 0.000036;
  const dense = (y) => Array.from({ length: 41 }, (_, i) => [west + i * 0.00025, y]);
  const pair = [dense(lat), dense(lat + near), [[east, lat], [east, lat + near]]];
  pair[2] = [[west + 40 * 0.00025, lat], [west + 40 * 0.00025, lat + near]];
  const graph = buildRailGraph(pair, { stepAcross: false, fine: true });
  const path = routeOnGraph(graph, { lat, lng: west }, { lat: lat + near, lng: west });
  assert.ok(path);
  assert.ok(length(path) > 1200, "no step across 4 m of space before the junction");
  const along = routeOnGraph(graph, { lat, lng: west }, { lat, lng: west + 40 * 0.00025 });
  assert.ok(along.length >= 40, "every point of the line is kept");
});

test("an own route leaves out a middle point the rails cannot reach", async () => {
  const a = [53.8, -1.5];
  const stray = [53.8005, -1.4975];
  const b = [53.8, -1.49];
  const calls = [];
  const path = await ownRailRoute([a, stray, b], async (p, q) => {
    calls.push([p, q]);
    if (p === stray || q === stray) return [p, [53.85, -1.5], q];
    return [p, q];
  });
  assert.deepEqual(path, [a, b]);
  assert.equal(await ownRailRoute([a, b], async () => [a, [53.85, -1.5], b]), null);
});

test("a route line is smoothed through its own points and keeps both ends", async () => {
  const { filletRailRoute } = await import("./service-route.js");
  const path = [[53.8, -1.5], [53.8, -1.499], [53.8003, -1.4985], [53.8012, -1.497], [53.8, -1.496]];
  const out = filletRailRoute(path);
  assert.deepEqual(out[0], path[0]);
  assert.ok(out.length > path.length, "points are added between the mapped ones");
  for (const p of path) assert.ok(out.some((q) => Math.abs(q[0] - p[0]) < 1e-9 && Math.abs(q[1] - p[1]) < 1e-9), "every mapped point is kept");
});
