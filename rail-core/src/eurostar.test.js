import assert from "node:assert/strict";
import test from "node:test";
import { LILLE_LINE, withLilleEuropeVia } from "./eurostar.js";
import { serviceRoute } from "./service-route.js";

const via = (lat, lng, index) => ({ lat, lng, loose: { lat, lng }, call: true, index });
const STPANCRAS = via(51.53253, -0.1269, 0);
const EBBSFLEET = via(51.44298, 0.32092, 1);
const PARIS = via(48.8805227, 2.3547846, 5);
const BRUSSELS = via(50.8359803, 4.3361404, 6);
const LILLE = via(50.6360451, 3.0712488, 4);

test("Lille Europe goes between Britain and the first stop beyond it, whether it is Paris or Brussels", () => {
  for (const end of [PARIS, BRUSSELS]) {
    const out = withLilleEuropeVia([STPANCRAS, EBBSFLEET, end]);
    assert.equal(out.length, 4);
    assert.deepEqual(out.map((v) => v.index), [0, 1, -1, end.index]);
    assert.equal(out[2].lat, LILLE_LINE.lat);
    assert.equal(out[2].gate, true, "passed, not stopped at, so the router does not turn back there");
  }
});

test("Amsterdam via Brussels gets Lille once, before the first continental stop", () => {
  const rotterdam = via(51.9250583, 4.4692308, 7);
  const amsterdam = via(52.3791235, 4.9007656, 8);
  const out = withLilleEuropeVia([STPANCRAS, EBBSFLEET, BRUSSELS, rotterdam, amsterdam]);
  assert.deepEqual(out.map((v) => v.index), [0, 1, -1, 6, 7, 8]);
});

test("nothing is added to a service that stays in Britain, calls at Lille, or has no British start", () => {
  const home = [STPANCRAS, EBBSFLEET];
  assert.equal(withLilleEuropeVia(home), home);
  const calls = [STPANCRAS, EBBSFLEET, LILLE, PARIS];
  assert.equal(withLilleEuropeVia(calls), calls);
  const onlyContinent = [PARIS, BRUSSELS];
  assert.equal(withLilleEuropeVia(onlyContinent), onlyContinent);
});

test("a Eurostar service is routed through Lille Europe without turning back there", async () => {
  const stop = (index, lat, lng, tpl, more = {}) => ({
    index, lat, lng, tpl, crs: null, calling: true, kind: "stop", cancelled: false, platform: null, path: null, line: null, ...more,
  });
  const stops = [
    stop(0, 51.53253, -0.1269, "STPANCI"),
    stop(1, 51.44298, 0.32092, "EBSFLTI"),
    stop(2, 48.8805227, 2.3547846, "PARISND"),
  ];
  const asked = [];
  const answer = await serviceRoute({ toc: "ES", stops }, {
    platforms: async () => ({}),
    rules: [],
    route: async (points) => {
      asked.push(points);
      return points.map((p) => [p[0], p[1]]);
    },
  });
  assert.ok(answer.path);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].length, 4);
  assert.equal(asked[0][2][0], LILLE_LINE.lat);
  assert.equal(asked[0][2][2].gate, true);
  assert.equal(asked[0][3][2]?.flex, true, "Paris is a soft stop at its station");
});
