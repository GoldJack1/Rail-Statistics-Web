import assert from "node:assert/strict";
import test from "node:test";
import { ownRailRoute } from "./rail-router.js";
import { filletRailRoute } from "./service-route.js";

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

test("an own route leaves out a middle point the rails cannot reach", async () => {
  const a = [53.8, -1.5];
  const stray = [53.8005, -1.4975];
  const b = [53.8, -1.49];
  const path = await ownRailRoute([a, stray, b], async (p, q) => {
    if (p === stray || q === stray) return [p, [53.85, -1.5], q];
    return [p, q];
  });
  assert.deepEqual(path, [a, b]);
  assert.equal(await ownRailRoute([a, b], async () => [a, [53.85, -1.5], b]), null);
});

test("the first or last stop is retried on the nearest reachable track when its own cannot be reached", async () => {
  const a = [53.8, -1.5];
  const b = [53.8, -1.49];
  const seen = [];
  const path = await ownRailRoute([a, b], async (p, q, options) => {
    seen.push(options.relaxed === true);
    return options.relaxed ? [p, q] : null;
  });
  assert.deepEqual(path, [a, b]);
  assert.deepEqual(seen, [false, true]);
});

test("a route line is smoothed through its own points and keeps both ends", () => {
  const path = [[53.8, -1.5], [53.8, -1.499], [53.8003, -1.4985], [53.8012, -1.497], [53.8, -1.496]];
  const out = filletRailRoute(path);
  assert.deepEqual(out[0], path[0]);
  assert.ok(out.length > path.length, "points are added between the mapped ones");
  for (const p of path) assert.ok(out.some((q) => Math.abs(q[0] - p[0]) < 1e-9 && Math.abs(q[1] - p[1]) < 1e-9), "every mapped point is kept");
});
