import assert from "node:assert/strict";
import test from "node:test";
import { withJunctionVias } from "./service-route.js";

const via = (lat, lng, index) => ({ lat, lng, loose: { lat, lng }, call: true, index });
const crossovers = { COPLHLW: [[53.7955, -1.5585], [53.7951, -1.5571]] };

test("a junction on the service puts its crossovers into the route, between the stops either side", () => {
  const vias = [via(53.79, -1.58, 0), via(53.8, -1.54, 10)];
  const stops = [{ index: 0, tpl: "A" }, { index: 5, tpl: "COPLHLW" }, { index: 10, tpl: "B" }];
  const out = withJunctionVias(vias, stops, crossovers);
  assert.equal(out.length, 4);
  assert.deepEqual([out[1].lat, out[1].lng], [53.7955, -1.5585]);
  assert.deepEqual([out[2].lat, out[2].lng], [53.7951, -1.5571]);
  assert.equal(out[1].call, false);
});

test("the points go in the order that matches the way the train is running", () => {
  const vias = [via(53.8, -1.54, 0), via(53.79, -1.58, 10)];
  const stops = [{ index: 0, tpl: "B" }, { index: 5, tpl: "COPLHLW" }, { index: 10, tpl: "A" }];
  const out = withJunctionVias(vias, stops, crossovers);
  assert.deepEqual([out[1].lat, out[1].lng], [53.7951, -1.5571]);
  assert.deepEqual([out[2].lat, out[2].lng], [53.7955, -1.5585]);
});

test("a service that does not go through that junction is left as it was", () => {
  const vias = [via(53.79, -1.58, 0), via(53.8, -1.54, 10)];
  const stops = [{ index: 0, tpl: "A" }, { index: 10, tpl: "B" }];
  assert.deepEqual(withJunctionVias(vias, stops, crossovers), vias);
  assert.deepEqual(withJunctionVias(vias, [{ index: 5, tpl: "COPLHLW" }], {}), vias);
});
