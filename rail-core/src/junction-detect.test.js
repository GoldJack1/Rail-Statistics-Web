import assert from "node:assert/strict";
import test from "node:test";
import { detectJunctions, insidePolygon } from "./junction-detect.js";

const square = (lat, lng, d) => [[lat - d, lng - d], [lat - d, lng + d], [lat + d, lng + d], [lat + d, lng - d]];

test("a point inside a polygon", () => {
  assert.equal(insidePolygon(51.5, -0.1, square(51.5, -0.1, 0.01)), true);
  assert.equal(insidePolygon(51.6, -0.1, square(51.5, -0.1, 0.01)), false);
});

test("three lines ending together are a junction, and one passing line is not", () => {
  const lines = [
    [[-0.101, 51.5], [-0.1, 51.5]],
    [[-0.1, 51.5], [-0.099, 51.5005]],
    [[-0.1, 51.5], [-0.099, 51.4995]],
    [[-0.101, 51.502], [-0.1, 51.502], [-0.099, 51.502]],
  ];
  const out = detectJunctions(lines, square(51.5, -0.1, 0.005), []);
  assert.equal(out.junctions.length, 1);
  assert.equal(out.junctions[0].degree, 3);
  assert.ok(Math.abs(out.junctions[0].lat - 51.5) < 0.0001);
});

test("a line ending on another line is a T, and switches close together are one junction", () => {
  const lines = [
    [[-0.101, 51.5], [-0.1, 51.5]],
    [[-0.1, 51.5], [-0.099, 51.5]],
    [[-0.1, 51.5], [-0.1, 51.501]],
    [[-0.1001, 51.5002], [-0.1, 51.5002]],
    [[-0.1, 51.5002], [-0.0999, 51.5003]],
    [[-0.1, 51.5002], [-0.0999, 51.5001]],
  ];
  const out = detectJunctions(lines, square(51.5, -0.1, 0.005), []);
  assert.equal(out.junctions.length, 1);
  assert.equal(out.junctions[0].switches, 2);
});

test("junctions outside the area are left out, and one on an existing marker says so", () => {
  const lines = [
    [[-0.101, 51.5], [-0.1, 51.5]],
    [[-0.1, 51.5], [-0.099, 51.5005]],
    [[-0.1, 51.5], [-0.099, 51.4995]],
  ];
  assert.equal(detectJunctions(lines, square(51.6, -0.1, 0.005), []).junctions.length, 0);
  const out = detectJunctions(lines, square(51.5, -0.1, 0.005), [{ id: "KENNJN", name: "Kennington Junction", kind: "junction", lat: 51.50002, lng: -0.1 }]);
  assert.equal(out.junctions[0].existing.id, "KENNJN");
});

test("a bad or huge area is refused", () => {
  assert.ok(detectJunctions([], [[1, 1], [2, 2]], []).error);
  assert.ok(detectJunctions([], square(51.5, -0.1, 0.5), []).error);
});
