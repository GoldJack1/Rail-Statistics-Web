import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { osgbToWgs84, wgs84ToOsgb } from "./osgb.js";

test("wgs84ToOsgb inverts osgbToWgs84", () => {
  const wgs = osgbToWgs84(530000, 183000);
  const grid = wgs84ToOsgb(wgs.lat, wgs.lon);
  assert.ok(Math.abs(grid.e - 530000) < 1);
  assert.ok(Math.abs(grid.n - 183000) < 1);
});

test("overrides replace an imported point, add custom points and survive being listed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "markers-"));
  const file = join(dir, "overrides.json");
  const mirror = join(dir, "mirror.json");
  process.env.MARKER_OVERRIDES_PATH = file;
  process.env.MARKER_OVERRIDES_MIRROR_PATHS = mirror;
  const mod = await import(`./marker-overrides.js?case=${Date.now()}`);
  const catalog = {
    prepare: () => ({
      all: () => [
        { id: "HGBYIS", lat: 51.546, lng: -0.104, name: "Highbury & Islington", crs: "HHY" },
        { id: "JUNC1", lat: 51.5, lng: -0.1, name: "", crs: null },
      ],
    }),
  };
  assert.equal(mod.saveMarkers({ points: [{ lat: 51.5, lng: -0.1 }] }).error, "a point needs an id or custom: true");
  assert.equal(mod.saveMarkers({ points: [{ id: "JUNC1", lat: 10, lng: 10 }] }).error, "each point needs a lat and lng inside Great Britain");
  const saved = mod.saveMarkers({
    points: [
      { id: "junc1", lat: 51.5001, lng: -0.1002, kind: "junction", name: "Test junction" },
      { custom: true, lat: 51.51, lng: -0.11, kind: "signal", name: "Signal A1" },
    ],
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.mirrored, 1);
  const body = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(body.points.JUNC1.lat, 51.5001);
  assert.equal(Object.values(body.points).filter((p) => p.custom).length, 1);
  assert.deepEqual(JSON.parse(readFileSync(mirror, "utf8")), body);
  const markers = mod.listMarkers(catalog, { west: -1, south: 51, east: 0, north: 52 });
  const junc = markers.find((m) => m.id === "JUNC1");
  assert.equal(junc.source, "override");
  assert.equal(junc.importedLat, 51.5);
  assert.ok(markers.some((m) => m.source === "custom" && m.kind === "signal"));
  assert.ok(mod.overrideGrid("JUNC1"));
  assert.equal(mod.overrideGrid(Object.keys(body.points).find((id) => id.startsWith("CP"))), null);
  assert.equal(mod.overridesForSite().JUNC1[0], 51.5001);
  mod.saveMarkers({ remove: ["JUNC1"] });
  assert.equal(mod.listMarkers(catalog, { west: -1, south: 51, east: 0, north: 52 }).find((m) => m.id === "JUNC1").source, "imported");
  writeFileSync(file, "not json");
  assert.deepEqual(mod.overridesForSite(), {});
  delete process.env.MARKER_OVERRIDES_MIRROR_PATHS;
});

test("imported points are told apart by name", async () => {
  const { kindOf } = await import("./marker-overrides.js");
  assert.equal(kindOf("HHY", "Highbury & Islington"), "station");
  assert.equal(kindOf("", "Doncaster Sig D108"), "signal");
  assert.equal(kindOf(null, "Glenrothes Signal Et867"), "signal");
  assert.equal(kindOf("", "Kennington Junction"), "junction");
  assert.equal(kindOf("", "Gillingham Jn"), "junction");
  assert.equal(kindOf("", "Barry Down Goods Loop"), "other");
  assert.equal(kindOf("", "Signalman Road Depot"), "other");
});

test("a line across the tracks is saved, kept through an edit and cleared with null", async () => {
  const dir = mkdtempSync(join(tmpdir(), "markers-gate-"));
  const file = join(dir, "overrides.json");
  process.env.MARKER_OVERRIDES_PATH = file;
  delete process.env.MARKER_OVERRIDES_MIRROR_PATHS;
  const mod = await import(`./marker-overrides.js?gate=${Date.now()}`);
  const gate = [[51.5, -0.1002], [51.5, -0.0998]];
  assert.equal(mod.saveMarkers({ points: [{ id: "LEEDSEJ", lat: 51.5, lng: -0.1, gate: [[51.5, -0.1], [52.5, -0.1]] }] }).error, "a line across the tracks needs 2 to 20 points and to be 5 to 1500 m long");
  assert.equal(mod.saveMarkers({ points: [{ id: "LEEDSEJ", lat: 51.5, lng: -0.1, gate }] }).ok, true);
  assert.deepEqual(mod.gatesForRoute().gates.LEEDSEJ, gate);
  mod.saveMarkers({ points: [{ id: "LEEDSEJ", lat: 51.5001, lng: -0.1, name: "Leeds East" }] });
  assert.deepEqual(mod.gatesForRoute().gates.LEEDSEJ, gate);
  mod.saveMarkers({ points: [{ id: "LEEDSEJ", lat: 51.5001, lng: -0.1, gate: null }] });
  assert.deepEqual(mod.gatesForRoute().gates, {});
});

test("route-through points are saved, kept through an edit, and cleared with null", async () => {
  const dir = mkdtempSync(join(tmpdir(), "markers-via-"));
  process.env.MARKER_OVERRIDES_PATH = join(dir, "overrides.json");
  delete process.env.MARKER_OVERRIDES_MIRROR_PATHS;
  const mod = await import(`./marker-overrides.js?via=${Date.now()}`);
  const via = [[53.7955, -1.5585], [53.7951, -1.5571]];
  assert.equal(mod.saveMarkers({ points: [{ id: "COPLHLW", lat: 53.795, lng: -1.557, via: [] }] }).error, "route-through points need 1 to 8 points inside Great Britain");
  assert.equal(mod.saveMarkers({ points: [{ id: "COPLHLW", lat: 53.795, lng: -1.557, via }] }).ok, true);
  assert.deepEqual(mod.viasForRoute().COPLHLW, via);
  mod.saveMarkers({ points: [{ id: "COPLHLW", lat: 53.7951, lng: -1.557, name: "Copley Hill West" }] });
  assert.deepEqual(mod.viasForRoute().COPLHLW, via);
  mod.saveMarkers({ points: [{ id: "COPLHLW", lat: 53.7951, lng: -1.557, via: null }] });
  assert.deepEqual(mod.viasForRoute(), {});
});
