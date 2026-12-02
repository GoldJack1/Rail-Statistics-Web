import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCatalog, openDayDb } from "./db.js";
import { applyTrustFrame, healTrustCancellations } from "./trust-apply.js";

const DAY = "2026-12-02";
const RID = "202612027689766";

/** The 20:02 Sheffield to Leeds, 2L30. The 14:39 run of the same headcode is not in the data, as on 2 December. */
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "trust-attr-"));
  const db = openDayDb(dir, DAY);
  const catalog = openCatalog(dir);
  catalog.prepare(`INSERT INTO corpus (stanox, tiploc, crs, name) VALUES ('79791', 'WNCOJN', NULL, 'Wincobank Junction')`).run();
  catalog.close();
  db.prepare(
    `INSERT INTO services (rid, uid, train_id, rs_id, toc, operator_name, origin_crs, origin_name,
      destination_crs, destination_name, via, service_type, cancelled, cancel_reason, delay_reason,
      is_charter, category, headcode, updated_at)
     VALUES (?, 'L89766', '2L30', NULL, 'NT', 'NT', 'SHF', NULL, 'LDS', NULL, NULL, 'passenger', 0, NULL, NULL, 0, NULL, '2L30', 1)`,
  ).run(RID);
  const call = db.prepare(
    `INSERT INTO calls (rid, tiploc, crs, seq, is_passing, cancelled, std, wtd, wtp, live_kind, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, 'working', 1)`,
  );
  call.run(RID, "SHEFFLD", "SHF", 0, 0, "20:02", "20:02", null);
  call.run(RID, "WNCOJN", null, 1, 1, null, null, "20:06");
  call.run(RID, "LEEDS", "LDS", 2, 0, "20:40", "20:40", null);
  db.close();
  return dir;
}

const at = (hour, minute) => String(Date.UTC(2026, 11, 2, hour, minute));
const cancelEnRoute = (dir, extra = {}) =>
  applyTrustFrame(
    dir,
    {
      header: { msg_type: "0002", msg_queue_timestamp: String(Date.now()) },
      body: { train_id: "772L302O02", toc_id: "71", loc_stanox: "79791", canx_type: "EN ROUTE", canx_reason_code: "JK", ...extra },
    },
    DAY,
  );
const state = (dir) => {
  const db = openDayDb(dir, DAY);
  try {
    return { ...db.prepare(`SELECT cancelled, cancel_reason FROM services WHERE rid = ?`).get(RID) };
  } finally {
    db.close();
  }
};

test("a cancel for the 14:39 run is not put on the 20:02 run that has the same headcode", () => {
  const dir = setup();
  cancelEnRoute(dir, { dep_timestamp: at(14, 39) });
  assert.deepEqual(state(dir), { cancelled: 0, cancel_reason: null });
});

test("a cancel for the 20:02 run still reaches it, and so does a message with no planned time", () => {
  const right = setup();
  cancelEnRoute(right, { dep_timestamp: at(20, 2) });
  assert.match(state(right).cancel_reason, /^TRUST:0002:JK@WNCOJN$/);
  const untimed = setup();
  cancelEnRoute(untimed);
  assert.match(state(untimed).cancel_reason, /^TRUST:0002:JK@WNCOJN$/, "no time to check, so it is allowed as before");
});

test("a movement for another run of the headcode is not laid on this one", () => {
  const dir = setup();
  applyTrustFrame(
    dir,
    {
      header: { msg_type: "0003" },
      body: { event_type: "DEPARTURE", train_id: "772L302O02", toc_id: "71", loc_stanox: "79791", planned_timestamp: at(14, 40), actual_timestamp: at(14, 41) },
    },
    DAY,
  );
  const db = openDayDb(dir, DAY);
  try {
    const call = db.prepare(`SELECT atd, atp FROM calls WHERE rid = ? AND tiploc = 'WNCOJN'`).get(RID);
    assert.equal(call.atp ?? null, null, "the 14:40 pass is not recorded against the 20:06 one");
  } finally {
    db.close();
  }
});

test("the heal brings back a service cancelled by a wrong match, and keeps one a message still supports", () => {
  const stale = setup();
  const db = openDayDb(stale, DAY);
  db.prepare(`UPDATE services SET cancelled = 1, cancel_reason = 'TRUST:0002:JK' WHERE rid = ?`).run(RID);
  healTrustCancellations(db, stale);
  db.close();
  assert.deepEqual(state(stale), { cancelled: 0, cancel_reason: null }, "no cancel message matches it");

  const real = setup();
  applyTrustFrame(
    real,
    {
      header: { msg_type: "0002", msg_queue_timestamp: String(Date.now()) },
      body: { train_id: "252L30MZ02", toc_id: "24", loc_stanox: "79791", dep_timestamp: at(20, 2), canx_type: "ON CALL", canx_reason_code: "JK" },
    },
    DAY,
  );
  assert.equal(state(real).cancelled, 1);
  const again = openDayDb(real, DAY);
  healTrustCancellations(again, real);
  again.close();
  assert.equal(state(real).cancelled, 1, "a cancel its own message supports stays");
});
