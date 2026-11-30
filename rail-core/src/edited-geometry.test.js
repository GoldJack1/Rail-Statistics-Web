import assert from "node:assert/strict";
import test from "node:test";
import { projectOnLine, substituteEdited } from "./edited-geometry.js";

// A straight imported line, and the same line reshaped to bow 6 m north in the middle.
const original = [[53.8, -1.5], [53.8, -1.499], [53.8, -1.498], [53.8, -1.497]];
const edited = [[53.8, -1.5], [53.80003, -1.4985], [53.80006, -1.4975], [53.8, -1.497]];

test("a point's place along a line and how far off it is", () => {
  const spot = projectOnLine(original, [53.80001, -1.4985]);
  assert.ok(spot.away < 2);
  assert.ok(spot.along > 85 && spot.along < 110);
});

test("the part of a route that ran along reshaped track follows the edit", () => {
  const route = [[53.79, -1.51], [53.8, -1.5], [53.8, -1.499], [53.8, -1.498], [53.8, -1.497], [53.79, -1.49]];
  const out = substituteEdited(route, [{ original, edited }]);
  assert.deepEqual(out[0], [53.79, -1.51]);
  assert.deepEqual(out[out.length - 1], [53.79, -1.49]);
  const middle = out.slice(1, -1);
  assert.ok(middle.some(([lat]) => lat > 53.80004), "the line now bows north with the edit");
  assert.ok(middle.length > 2);
});

test("a route that runs the other way, or does not touch the line, is handled", () => {
  const back = [[53.8, -1.497], [53.8, -1.498], [53.8, -1.499], [53.8, -1.5]];
  const out = substituteEdited(back, [{ original, edited }]);
  assert.deepEqual(out[0][1] > out[out.length - 1][1], true, "still runs east to west");
  assert.ok(out.some(([lat]) => lat > 53.80004));
  const apart = [[54.0, -1.5], [54.0, -1.49]];
  assert.deepEqual(substituteEdited(apart, [{ original, edited }]), apart);
});

test("a single point near the line is not a run, so nothing is replaced", () => {
  const brush = [[53.79, -1.5], [53.8, -1.4985], [53.79, -1.497]];
  assert.deepEqual(substituteEdited(brush, [{ original, edited }]), brush);
});
