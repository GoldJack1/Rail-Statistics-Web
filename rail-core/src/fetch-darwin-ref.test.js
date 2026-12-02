import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newestRefFiles, parseRefName, readReasons } from "./fetch-darwin-ref.js";

const xml = `<PportTimetableRef>
  <LocationRef tpl="ABRE" crs="ABH" toc="AW" locname="Abererch" />
  <LateRunningReasons>
    <Reason code="100" reasontext="This service has been delayed by a broken down train" />
    <Reason code="101" reasontext="Delayed &amp; held for a connection" />
  </LateRunningReasons>
  <CancellationReasons>
    <Reason code="100" reasontext="This service has been cancelled because of a broken down train" />
  </CancellationReasons>
</PportTimetableRef>`;

test("the reference files in a folder are told apart by timetable and version", () => {
  assert.deepEqual(parseRefName("gs://b/DarwinTimetableFiles/PPTimetable/20261202020534_ref_v4.xml.gz"), {
    id: "20261202020534",
    version: 4,
    name: "gs://b/DarwinTimetableFiles/PPTimetable/20261202020534_ref_v4.xml.gz",
  });
  assert.equal(parseRefName("gs://b/x/20261202020534_v8.xml.gz"), null, "a timetable file is not a reference file");
  const newest = newestRefFiles([
    "p/20261201020534_ref_v4.xml.gz",
    "p/20261202020534_ref_v3.xml.gz",
    "p/20261202020534_ref_v4.xml.gz",
    "p/20261202020534_v8.xml.gz",
    "p/20261202020534_ref_v2.xml.gz",
  ]);
  assert.equal(newest.id, "20261202020534");
  assert.deepEqual(newest.files.map((f) => f.version), [2, 3, 4]);
  assert.equal(newestRefFiles(["p/Test-File-Transfer.txt"]), null);
});

test("the late-running and cancellation reasons are read, with the XML escapes undone", () => {
  const reasons = readReasons(xml);
  assert.equal(reasons.late["100"], "This service has been delayed by a broken down train");
  assert.equal(reasons.late["101"], "Delayed & held for a connection");
  assert.deepEqual(Object.keys(reasons.cancellation), ["100"]);
  assert.deepEqual(readReasons("<PportTimetableRef />"), { late: {}, cancellation: {} });
});

test("reason wording is looked up from the file and follows it when it changes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "reasons-"));
  process.env.DATA_DIR = dir;
  const { reasonText, reasonCodesSource } = await import(`./reason-codes.js?case=${Date.now()}`);
  assert.equal(reasonText("late", "100"), null, "no file, no wording");
  writeFileSync(join(dir, "reason-codes.json"), JSON.stringify({ timetableId: "20261202020534", version: 4, late: { 100: "Late text" }, cancellation: { 100: "Cancel text" } }));
  assert.equal(reasonText("late", "100"), "Late text");
  assert.equal(reasonText("cancellation", 100), "Cancel text");
  assert.equal(reasonText("late", "JK"), null, "a two-letter Network Rail code is not a Darwin code");
  assert.equal(reasonCodesSource().timetableId, "20261202020534");
});
