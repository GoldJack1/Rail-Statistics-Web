import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const A = [53.8, -1.5];
const B = [53.8, -1.49];
const B2 = [53.8, -1.485];
const FAR = [54.5, -2.5];

async function withOverride(lines) {
  const dir = mkdtempSync(join(tmpdir(), "track-route-"));
  const file = join(dir, "overrides.json");
  writeFileSync(file, JSON.stringify({ added: Object.fromEntries(lines.map((points, i) => [`T${i}`, { points }])), edited: {}, hidden: [] }));
  process.env.TRACK_OVERRIDES_PATH = file;
  return import(`./service-route.js?case=${Date.now()}${Math.random()}`);
}

test("with no edited track near the stops the ordinary route stands", async () => {
  const mod = await withOverride([[[51.0, -0.1], [51.01, -0.1]]]);
  const out = await mod.routeWithTrackOverrides([A, B, FAR], {}, async () => assert.fail("not called"), async () => assert.fail("not called"));
  assert.equal(out, null);
});

test("a leg beside edited track is routed on our graph when that route runs along it", async () => {
  const drawn = [[53.8, -1.499], [53.8, -1.491]];
  const mod = await withOverride([drawn]);
  const asked = [];
  const external = async (points) => {
    asked.push(points);
    return points;
  };
  const onGraph = async () => [[53.8, -1.5], [53.8, -1.499], [53.8, -1.491], [53.8, -1.485]];
  const out = await mod.routeWithTrackOverrides([A, B2, FAR], {}, external, onGraph);
  assert.ok(out);
  assert.deepEqual(out[0], [53.8, -1.5]);
  assert.deepEqual(out[out.length - 1], FAR);
  // The leg away from the edit still goes to the rail router.
  assert.deepEqual(asked, [[B2, FAR]]);
});

test("a graph route that does not use the edited track is not used", async () => {
  const mod = await withOverride([[[53.8, -1.499], [53.8, -1.491]]]);
  const onGraph = async () => [[53.801, -1.5], [53.801, -1.485]];
  const out = await mod.routeWithTrackOverrides([A, B2], {}, async (points) => points, onGraph);
  assert.equal(out, null);
});

test("a leg the router cannot route fails the whole line as it did before", async () => {
  const mod = await withOverride([[[53.8, -1.499], [53.8, -1.491]]]);
  const onGraph = async () => [[53.8, -1.5], [53.8, -1.499], [53.8, -1.491], [53.8, -1.485]];
  const out = await mod.routeWithTrackOverrides([A, B2, FAR], {}, async () => null, onGraph);
  assert.equal(out, null);
});

test("pairTouchesOverride and pathUsesOverride", async () => {
  const mod = await withOverride([[[53.8, -1.499], [53.8, -1.491]]]);
  const lines = [[[53.8, -1.499], [53.8, -1.491]]];
  assert.equal(mod.pairTouchesOverride(A, B, lines), true);
  assert.equal(mod.pairTouchesOverride(FAR, [54.6, -2.5], lines), false);
  assert.equal(mod.pathUsesOverride([[53.8, -1.498], [53.8, -1.495], [53.8, -1.492]], lines), true);
  assert.equal(mod.pathUsesOverride([[53.81, -1.498], [53.81, -1.495]], lines), false);
});

test("a gap in the imported track is crossed once track is drawn across it, on the real graph", async () => {
  const dir = mkdtempSync(join(tmpdir(), "track-graph-"));
  const railFile = join(dir, "rail.json");
  // Two stretches of line with a gap of about 300 m between them, as [lon, lat].
  writeFileSync(railFile, JSON.stringify({
    lines: [
      [[-1.5, 53.8], [-1.498, 53.8], [-1.496, 53.8]],
      [[-1.49, 53.8], [-1.488, 53.8], [-1.486, 53.8]],
    ],
  }));
  process.env.PASSENGER_RAIL_JSON = railFile;
  const overrides = join(dir, "overrides.json");
  process.env.TRACK_OVERRIDES_PATH = overrides;
  const rail = await import(`./passenger-rail.js?case=${Date.now()}${Math.random()}`);
  const from = [53.8, -1.4995];
  const to = [53.8, -1.4865];
  assert.equal(await rail.routeLegOnGraph(from, to), null);

  writeFileSync(overrides, JSON.stringify({ added: { T1: { points: [[53.8, -1.496], [53.8, -1.49]] } }, edited: {}, hidden: [] }));
  const leg = await rail.routeLegOnGraph(from, to);
  assert.ok(leg, "the graph is rebuilt with the drawn track");
  assert.ok(leg.some(([, lng]) => lng > -1.4955 && lng < -1.4905), "the route crosses the gap");
});

test("edited track limited to a junction is not used by a service that does not call there", async () => {
  const dir = mkdtempSync(join(tmpdir(), "track-only-"));
  const file = join(dir, "overrides.json");
  writeFileSync(file, JSON.stringify({ added: { T0: { points: [[53.8, -1.499], [53.8, -1.491]], only: ["COPLEYW"] } }, edited: {}, hidden: [] }));
  process.env.TRACK_OVERRIDES_PATH = file;
  const mod = await import(`./service-route.js?case=${Date.now()}${Math.random()}`);
  const onGraph = async () => [[53.8, -1.5], [53.8, -1.499], [53.8, -1.491], [53.8, -1.485]];
  const external = async (points) => points;
  assert.equal(await mod.routeWithTrackOverrides([A, B2], { tiplocs: new Set(["LEEDS"]) }, external, onGraph), null);
  const used = await mod.routeWithTrackOverrides([A, B2], { tiplocs: new Set(["COPLEYW"]) }, external, onGraph);
  assert.ok(used);
});
