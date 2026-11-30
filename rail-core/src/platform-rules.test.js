import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("a stand fix replaces that platform and a missing rules file stays empty", async () => {
  const dir = mkdtempSync(join(tmpdir(), "platform-rules-"));
  const fixes = join(dir, "fixes.json");
  writeFileSync(fixes, JSON.stringify({
    stands: [{ near: [53.8, -1.5], withinM: 800, ref: "3", lat: 53.81, lng: -1.51 }],
  }));
  process.env.PLATFORM_FIXES_PATH = fixes;
  process.env.PLATFORM_RULES_PATH = join(dir, "absent.json");
  const mod = await import(`./platform-rules.js?case=${Date.now()}`);
  assert.equal(mod.readPlatformRules(), null);
  const coords = { "2": { lat: 53.8, lng: -1.5, ends: [[53.8, -1.5], [53.8, -1.5]] } };
  mod.applyPlatformFixes(coords, [{ id: "2", lat: 53.8, lng: -1.5, platform: "3" }]);
  assert.equal(coords["2"].lat, 53.81);
  assert.deepEqual(coords["2"].stand, [53.81, -1.51]);

  process.env.PLATFORM_FIXES_PATH = join(dirname(fileURLToPath(import.meta.url)), "../config/platform-fixes.json");
  const live = await import(`./platform-rules.js?huddersfield=${Date.now()}`);
  const huddersfield = {
    "roads~1": { lat: 53.64833, lng: -1.784869 },
    "roads~4A": { lat: 53.649052, lng: -1.784395 },
  };
  const here = { lat: 53.64843, lng: -1.78515 };
  live.applyPlatformFixes(huddersfield, [
    { id: "booked1", ...here, platform: "1" },
    { id: "booked4", ...here, platform: "4" },
    { id: "roads", ...here, platform: "*" },
  ]);
  assert.equal(huddersfield.booked1.lat, 53.647739);
  assert.equal(huddersfield.booked4.lat, 53.649021);
  assert.equal(huddersfield["roads~4A"], undefined);
  assert.deepEqual(huddersfield["roads~1"].stand, [53.647739, -1.785214]);
  assert.equal(huddersfield["roads~3"].lng, -1.784417);
});

test("saving platform fixes replaces a stand at that station and keeps the rest", async () => {
  const dir = mkdtempSync(join(tmpdir(), "platform-save-"));
  const fixes = join(dir, "fixes.json");
  const mirror = join(dir, "mirror.json");
  writeFileSync(fixes, JSON.stringify({
    stands: [
      { ref: "4", near: [51.546, -0.104], withinM: 300, lat: 51.5, lng: -0.1 },
      { ref: "4", near: [53.0, -1.0], withinM: 300, lat: 53.0, lng: -1.0 },
    ],
    stations: [{ near: [1, 1], stands: [] }],
  }));
  process.env.PLATFORM_FIXES_PATH = fixes;
  process.env.PLATFORM_FIXES_MIRROR_PATHS = mirror;
  const mod = await import(`./platform-rules.js?save=${Date.now()}`);
  assert.equal(mod.savePlatformFixes({ near: [51.546, -0.104], stands: [{ ref: "9", lat: 80, lng: 0 }] }).error, "platform 9 is too far from the station");
  const result = mod.savePlatformFixes({ near: [51.546, -0.104], stands: [{ ref: "4", lat: 51.54615, lng: -0.103098 }, { ref: "7", lat: 51.545956, lng: -0.10497 }] });
  assert.equal(result.ok, true);
  assert.equal(result.mirrored, 1);
  const body = JSON.parse(readFileSync(fixes, "utf8"));
  assert.equal(body.stands.length, 3);
  assert.equal(body.stands.find((fix) => fix.ref === "4" && fix.near[0] === 53).lat, 53);
  assert.equal(body.stands.find((fix) => fix.ref === "4" && fix.near[0] !== 53).lat, 51.54615);
  assert.equal(body.stations.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(mirror, "utf8")), body);
  delete process.env.PLATFORM_FIXES_MIRROR_PATHS;
});

test("renaming a platform moves its fix and drops the old number at that station", async () => {
  const dir = mkdtempSync(join(tmpdir(), "platform-rename-"));
  const fixes = join(dir, "fixes.json");
  writeFileSync(fixes, JSON.stringify({ stands: [{ ref: "4", near: [51.546, -0.104], withinM: 300, lat: 51.5, lng: -0.1 }], stations: [] }));
  process.env.PLATFORM_FIXES_PATH = fixes;
  const mod = await import(`./platform-rules.js?rename=${Date.now()}`);
  assert.equal(mod.savePlatformFixes({ near: [51.546, -0.104], stands: [{ ref: "4A", was: "4", lat: 51.5461, lng: -0.1031 }] }).ok, true);
  let body = JSON.parse(readFileSync(fixes, "utf8"));
  assert.deepEqual(body.stands.map((fix) => fix.ref), ["4A"]);
  assert.deepEqual(body.stations[0].drop, ["4"]);
  mod.savePlatformFixes({ near: [51.546, -0.104], stands: [{ ref: "4", was: "4A", lat: 51.5461, lng: -0.1031 }] });
  body = JSON.parse(readFileSync(fixes, "utf8"));
  assert.deepEqual(body.stands.map((fix) => fix.ref), ["4"]);
  assert.deepEqual(body.stations[0].drop, ["4A"]);
});
