import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const base = [
  [[-1.5, 53.8], [-1.49, 53.81], [-1.48, 53.82]],
  [[-1.4, 53.7], [-1.39, 53.71]],
];

async function fresh() {
  const dir = mkdtempSync(join(tmpdir(), "tracks-"));
  process.env.TRACK_OVERRIDES_PATH = join(dir, "overrides.json");
  process.env.TRACK_OVERRIDES_MIRROR_PATHS = join(dir, "mirror.json");
  const mod = await import(`./track-overrides.js?case=${Date.now()}${Math.random()}`);
  return { mod, dir };
}

test("an imported line keeps its name from its ends and its point count", async () => {
  const { mod } = await fresh();
  assert.equal(mod.lineId(base[0]), mod.lineId(base[0].map((p) => [...p])));
  assert.notEqual(mod.lineId(base[0]), mod.lineId(base[1]));
});

test("added, edited and hidden lines change the graph's lines and nothing else", async () => {
  const { mod, dir } = await fresh();
  assert.deepEqual(mod.effectiveLines(base), base);
  assert.equal(mod.trackOverridesStamp(), 0);

  const added = mod.saveTracks({ add: [{ points: [[53.9, -1.6], [53.91, -1.59]], name: "Missing chord" }] });
  assert.equal(added.ok, true);
  assert.equal(added.mirrored, 1);
  assert.ok(mod.trackOverridesStamp() > 0);
  let lines = mod.effectiveLines(base);
  assert.equal(lines.length, 3);
  assert.deepEqual(lines[2][0], [-1.6, 53.9]);

  const id = mod.lineId(base[0]);
  mod.saveTracks({ edit: [{ id, points: [[53.8, -1.5], [53.805, -1.495], [53.82, -1.48]] }] });
  lines = mod.effectiveLines(base);
  assert.equal(lines[0].length, 3);
  assert.deepEqual(lines[0][1], [-1.495, 53.805]);

  mod.saveTracks({ hide: [mod.lineId(base[1])] });
  assert.equal(mod.effectiveLines(base).length, 2);

  const listed = mod.listTracks(base, { west: -2, south: 53, east: -1, north: 54 });
  assert.deepEqual(listed.map((l) => l.source).sort(), ["added", "edited", "hidden"]);
  assert.equal(listed.find((l) => l.source === "added").name, "Missing chord");

  mod.saveTracks({ restore: [id, mod.lineId(base[1])] });
  assert.deepEqual(mod.effectiveLines(base).slice(0, 2), base);
  mod.saveTracks({ remove: [added.ids[0]] });
  assert.deepEqual(mod.effectiveLines(base), base);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "mirror.json"), "utf8")), JSON.parse(readFileSync(join(dir, "overrides.json"), "utf8")));
});

test("bad tracks are refused", async () => {
  const { mod } = await fresh();
  assert.ok(mod.saveTracks({ add: [{ points: [[53.9, -1.6]] }] }).error);
  assert.ok(mod.saveTracks({ add: [{ points: [[10, 10], [11, 11]] }] }).error);
  assert.ok(mod.saveTracks({ edit: [{ id: "", points: [[53.9, -1.6], [53.91, -1.59]] }] }).error);
  assert.equal(mod.saveTracks({}).error, "nothing to save");
});

test("a missing or broken file leaves the lines as imported", async () => {
  const { mod } = await fresh();
  writeFileSync(process.env.TRACK_OVERRIDES_PATH, "not json");
  assert.deepEqual(mod.effectiveLines(base), base);
});

test("the maps are given added and edited lines, and not hidden ones", async () => {
  const { mod } = await fresh();
  assert.deepEqual(mod.publicTrackOverrides().added, []);
  const added = mod.saveTracks({ add: [{ points: [[53.9, -1.6], [53.91, -1.59]], name: "Chord" }] });
  mod.saveTracks({ edit: [{ id: mod.lineId(base[0]), points: [[53.8, -1.5], [53.82, -1.48]] }], hide: [mod.lineId(base[1])] });
  const out = mod.publicTrackOverrides(base);
  assert.equal(out.added.length, 1);
  assert.equal(out.added[0].id, added.ids[0]);
  assert.equal(out.added[0].name, "Chord");
  assert.equal(out.edited.length, 1);
  assert.deepEqual(out.edited[0].points, [[53.8, -1.5], [53.82, -1.48]]);
  assert.ok(out.revision > 0);
  // The old track of the edited line and of the hidden one is sent to be taken out of the tiles.
  assert.equal(out.masks.length, 2);
  assert.deepEqual(out.masks[0][0], [53.8, -1.5]);
  assert.deepEqual(mod.publicTrackOverrides().masks, []);
});
