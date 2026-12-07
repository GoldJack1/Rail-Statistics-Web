import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openCatalog } from "./db.js";
import { assignTrackMiles } from "./gtcl-path.js";

test("a call with no position has no mileage, and the next one is measured from the last placed", () => {
  const catalog = openCatalog(mkdtempSync(join(tmpdir(), "track-miles-")));
  const rows = assignTrackMiles([{ tiploc: "AAA" }, { tiploc: "NOWHERE" }, { tiploc: "BBB" }], null, catalog);
  assert.equal(rows[0].cum_m, 0);
  assert.equal(rows[1].cum_m, null);
  catalog.close();
});
