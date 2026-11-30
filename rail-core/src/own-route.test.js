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

test("a stop on a dead end, that can be reached but not left, is dropped and the line goes on without it", async () => {
  const a = [53.8, -1.5];
  const deadEnd = [53.8, -1.495];
  const b = [53.8, -1.49];
  const c = [53.8, -1.485];
  const path = await ownRailRoute([a, deadEnd, b, c], async (from, to) => {
    // From the dead end nothing can be reached; the end itself can be reached from the start.
    if (from[0] === deadEnd[0] && from[1] === deadEnd[1]) return null;
    return [from, to];
  });
  assert.ok(path, "the line is drawn");
  assert.ok(!path.some((p) => p[1] === deadEnd[1]), "without the dead-end stop");
  assert.deepEqual(path[0], a);
  assert.deepEqual(path[path.length - 1], c);
});

test("a line that goes far round, or leaves out many stops, is refused so the service is drawn another way", async () => {
  const stops = [[53.8, -1.5], [53.8, -1.49], [53.8, -1.48], [53.8, -1.47]];
  // Every leg is fine on its own, but the line runs 3 times as far as the stops are apart.
  const longWay = await ownRailRoute(stops, async (from, to) => [from, [from[0] + 0.05, (from[1] + to[1]) / 2], to]);
  assert.equal(longWay, null, "too long for the chain of stops");
  // Most middle stops cannot be reached, so the line would not be the journey.
  const six = [[53.8, -1.5], [53.8, -1.49], [53.8, -1.48], [53.8, -1.47], [53.8, -1.46], [53.8, -1.45]];
  const mostlyLeftOut = await ownRailRoute(six, async (from, to) => (to[1] === -1.45 || to[1] === -1.5 ? [from, to] : null));
  assert.equal(mostlyLeftOut, null, "four of the six points left out");
  assert.ok(await ownRailRoute(stops, async (from, to) => [from, to]), "an ordinary line is kept");
});
