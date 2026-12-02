import assert from "node:assert/strict";
import test from "node:test";
import { lineThrough, requestFor } from "./rs-rail-router/path.js";
import { filletRailRoute } from "./service-route.js";

/** A router that joins the points in a straight line, unless told a stop cannot be reached. */
function fakeRouter({ unreachable = [], detour = 0 } = {}) {
  const calls = [];
  return {
    calls,
    route(request) {
      calls.push(request);
      const { points } = request;
      for (let i = 0; i < points.length; i++) {
        if (unreachable.some((u) => u[0] === points[i][0] && u[1] === points[i][1])) {
          return { error: i === points.length - 1 ? `No route between stop ${i} and stop ${i + 1}` : `No route between stop ${i} and stop ${i + 1}` };
        }
      }
      const coordinates = [];
      points.forEach((p, i) => {
        if (i > 0 && detour) coordinates.push([p[0] + detour, (points[i - 1][1] + p[1]) / 2]);
        coordinates.push(p);
      });
      return { coordinates };
    },
  };
}

test("the stops are asked for soft where the track is not known, exact on a platform, and without turning back at a gate", () => {
  const request = requestFor([
    [53.8, -1.5],
    [53.81, -1.49, { flex: true }],
    [53.82, -1.48, { gate: [[53.82, -1.49], [53.82, -1.47]] }],
    [53.83, -1.47],
  ]);
  assert.deepEqual(request.modes, ["hard", "soft", "soft", "hard"]);
  assert.deepEqual(request.reverse, [true, true, false, true]);
  assert.deepEqual(request.points[2], [53.82, -1.48]);
  assert.equal(request.profile, "train");
});

test("a line is drawn through every stop, and refused when it has no router", () => {
  const a = [53.8, -1.5];
  const b = [53.8, -1.49];
  assert.deepEqual(lineThrough(fakeRouter(), [a, b]), [a, b]);
  assert.equal(lineThrough(null, [a, b]), null);
  assert.equal(lineThrough(fakeRouter(), [a]), null);
});

test("a middle stop the track cannot reach is left out, and the line goes on without it", () => {
  const a = [53.8, -1.5];
  const stray = [53.8005, -1.4975];
  const b = [53.8, -1.49];
  const router = fakeRouter({ unreachable: [stray] });
  const path = lineThrough(router, [a, stray, b]);
  assert.deepEqual(path, [a, b]);
  assert.equal(router.calls.length, 2);
});

test("when the exact spots give no line, the stops are put on the nearest track that will do", () => {
  const a = [53.8, -1.5];
  const b = [53.8, -1.49];
  const router = {
    modes: [],
    route(request) {
      this.modes.push(request.modes.join());
      return request.modes.includes("hard") ? { error: "No route between stop 1 and stop 2" } : { coordinates: request.points };
    },
  };
  assert.deepEqual(lineThrough(router, [a, b]), [a, b]);
  assert.deepEqual(router.modes, ["hard,hard", "soft,soft"]);
});

test("an exact stop that sends a leg the long way round is asked for soft, and the last stop stays exact", () => {
  const BAD = -1.45;
  const calls = [];
  const router = {
    route(request) {
      calls.push(request.modes.join());
      const { points, modes } = request;
      // A leg is 10 km, or 100 km when an end of it is the bad stop asked for exactly.
      const legM = points.slice(1).map((p, i) => {
        const bad = (points[i][1] === BAD && modes[i] === "hard") || (p[1] === BAD && modes[i + 1] === "hard");
        return bad ? 100_000 : 10_000;
      });
      return { coordinates: points, legM, distanceM: legM.reduce((a, b) => a + b, 0) };
    },
  };
  const stops = [[53.8, -1.5], [53.85, BAD], [53.9, -1.4], [53.95, -1.3]];
  const path = lineThrough(router, stops);
  assert.ok(path);
  // Asked for exactly, then on soft stops to compare, then with the stops at the ends of the long legs softened.
  assert.deepEqual(calls, ["hard,hard,hard,hard", "soft,soft,soft,soft", "soft,soft,soft,hard"]);
});

test("a line with no long leg is asked for once on exact stops, and once on soft to check it", () => {
  const calls = [];
  const router = {
    route(request) {
      calls.push(request.modes.join());
      const legM = request.points.slice(1).map(() => 10_000);
      return { coordinates: request.points, legM, distanceM: legM.reduce((a, b) => a + b, 0) };
    },
  };
  lineThrough(router, [[53.8, -1.5], [53.85, -1.45], [53.9, -1.4]]);
  assert.deepEqual(calls, ["hard,hard,hard", "soft,soft,soft"]);
});

test("an end the track cannot reach gives no line", () => {
  const a = [53.8, -1.5];
  const b = [53.8, -1.49];
  assert.equal(lineThrough(fakeRouter({ unreachable: [b] }), [a, b]), null);
});

test("a line that goes far round, or leaves out many stops, is refused so the service is drawn another way", () => {
  const stops = [[53.8, -1.5], [53.8, -1.49], [53.8, -1.48], [53.8, -1.47]];
  assert.equal(lineThrough(fakeRouter({ detour: 0.05 }), stops), null, "too long for the chain of stops");
  const six = [[53.8, -1.5], [53.8, -1.49], [53.8, -1.48], [53.8, -1.47], [53.8, -1.46], [53.8, -1.45]];
  assert.equal(lineThrough(fakeRouter({ unreachable: six.slice(1, 5) }), six), null, "four of the six points left out");
  assert.ok(lineThrough(fakeRouter(), stops), "an ordinary line is kept");
});

test("a route line is smoothed through its own points and keeps both ends", () => {
  const path = [[53.8, -1.5], [53.8, -1.499], [53.8003, -1.4985], [53.8012, -1.497], [53.8, -1.496]];
  const out = filletRailRoute(path);
  assert.deepEqual(out[0], path[0]);
  assert.ok(out.length > path.length, "points are added between the mapped ones");
  for (const p of path) assert.ok(out.some((q) => Math.abs(q[0] - p[0]) < 1e-9 && Math.abs(q[1] - p[1]) < 1e-9), "every mapped point is kept");
});

