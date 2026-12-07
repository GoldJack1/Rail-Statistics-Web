import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { applyParsed, parseDarwinPportXml } from "./darwin-xml.js";
import { openDayDb } from "./db.js";

// 5R55 on 7 December 2026, as Darwin's timetable file lists it.
const XML = `<Pport><Journey rid="202612078065292" uid="P65292" trainId="5R55" ssd="2026-12-07" toc="NT" trainCat="EE" isPassengerSvc="false">
  <OPOR tpl="DONC" act="TB" plat="8" wtd="18:13" />
  <PP tpl="ADWICK" plat="2" wtp="18:18" />
  <OPIP tpl="SKLWJN" act="RMOP" wta="18:20:30" wtd="18:44" />
  <OPDT tpl="DONC" act="TF" plat="8" wta="18:56" />
</Journey></Pport>`;

test("an empty train keeps its calling points on import", () => {
  const db = openDayDb(mkdtempSync(join(tmpdir(), "empties-")), "2026-12-07");
  const parsed = parseDarwinPportXml(XML);
  assert.equal(parsed.fullJourney, true);
  applyParsed(db, parsed);
  const calls = db.prepare("SELECT tiploc FROM calls WHERE rid = '202612078065292' ORDER BY seq").all();
  assert.deepEqual(calls.map((c) => c.tiploc), ["DONC", "ADWICK", "SKLWJN", "DONC"]);
  db.close();
});
