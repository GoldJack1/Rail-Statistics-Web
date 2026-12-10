import { test } from "node:test";
import assert from "node:assert/strict";
import { createRadarLegs, simplify, speedShape } from "./radar-legs.js";

test("a straight run of points is thinned to its ends, and a bend is kept", () => {
  const straight = [[53, -1.5], [53.001, -1.5], [53.002, -1.5]];
  assert.equal(simplify(straight).length, 2);
  const bend = [[53, -1.5], [53.001, -1.49], [53.002, -1.5]];
  assert.equal(simplify(bend).length, 3);
});

test("legs too short, too long or not legs are answered without routing", async () => {
  const legs = createRadarLegs();
  assert.deepEqual(legs.lookup([[53, -1.5, 53.0001, -1.5], [50, -1.5, 57, -1.5], "x"]), [[], [], []]);
  assert.equal(legs.waiting(), 0);
  await legs.close();
});

test("each point carries the speed of the stretch ending there, and a change of speed is kept", () => {
  const path = [[53, -1.5], [53.001, -1.5], [53.002, -1.5]];
  assert.deepEqual(speedShape(path, [[0, 1, 40], [1, 2, 160]]), [[53, -1.5, 40], [53.001, -1.5, 40], [53.002, -1.5, 160]]);
  assert.deepEqual(speedShape(path, []), [[53, -1.5, 0], [53.002, -1.5, 0]]);
});
