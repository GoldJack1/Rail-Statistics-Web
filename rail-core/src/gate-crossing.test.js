import assert from "node:assert/strict";
import test from "node:test";
import { gateCrossing, readGate } from "./gate-crossing.js";

const gate = [[51.5, -0.1002], [51.5, -0.0998]];

test("a gate must be two points a sensible length apart", () => {
  assert.ok(readGate(gate));
  assert.equal(readGate([[51.5, -0.1], [51.5, -0.1]]), null);
  assert.equal(readGate([[51.5, -0.1], [51.6, -0.1]]), null);
  assert.ok(readGate([[51.5, -0.1002], [51.5003, -0.1], [51.5, -0.0998]]));
  assert.equal(readGate(Array.from({ length: 21 }, (_, i) => [51.5 + i * 1e-5, -0.1])), null);
  assert.equal(readGate([[51.5, -0.1]]), null);
});

test("the dot sits where the route crosses the gate", () => {
  const path = [[51.499, -0.1001], [51.501, -0.0999]];
  const at = gateCrossing(path, gate, { lat: 51.5, lng: -0.1 });
  assert.ok(Math.abs(at.lat - 51.5) < 1e-5);
  assert.ok(Math.abs(at.lng - -0.1) < 1e-5);
});

test("a route that misses the gate gets nothing, and the nearest crossing wins", () => {
  assert.equal(gateCrossing([[51.499, -0.0995], [51.501, -0.0995]], gate, { lat: 51.5, lng: -0.1 }), null);
  const twice = [[51.499, -0.1001], [51.501, -0.1001], [51.501, -0.0999], [51.499, -0.0999]];
  const at = gateCrossing(twice, gate, { lat: 51.5, lng: -0.0999 });
  assert.ok(Math.abs(at.lng - -0.0999) < 1e-5);
});

test("a line that bends across the tracks crosses where the route does", () => {
  const bent = [[51.5, -0.1002], [51.5, -0.1], [51.5004, -0.0998]];
  const path = [[51.5002, -0.0999], [51.4998, -0.0999]];
  const at = gateCrossing(path, bent, { lat: 51.5, lng: -0.1 });
  assert.ok(at);
  assert.ok(Math.abs(at.lng - -0.0999) < 1e-5);
});
