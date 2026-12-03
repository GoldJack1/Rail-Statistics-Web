import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCatalog, openDayDb } from "./db.js";
import { cancellationForCall, serviceCancellationFields } from "./service-cancel.js";
import { trustReasonText } from "./reason-codes.js";
import { applyTrustFrame, healTrustCancellations } from "./trust-apply.js";

const DAY = "2026-12-02";
const RID = "202612027689766";
const OLD_TRAIN = "762L30MM02";
const NEW_TRAIN = "252L30MZ02";

/** A service with three calls, Sheffield, Meadowhall and Leeds, and a stanox for Meadowhall to cancel from. */
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "trust-react-"));
  const db = openDayDb(dir, DAY);
  const catalog = openCatalog(dir);
  catalog.prepare(`INSERT INTO corpus (stanox, tiploc, crs, name) VALUES ('25316', 'MEADWHL', 'MHS', 'Meadowhall')`).run();
  catalog.close();
  db.prepare(
    `INSERT INTO services (rid, uid, train_id, rs_id, toc, operator_name, origin_crs, origin_name,
      destination_crs, destination_name, via, service_type, cancelled, cancel_reason, delay_reason,
      is_charter, category, headcode, updated_at)
     VALUES (?, 'L89766', '2L30', NULL, 'NT', 'NT', 'SHF', NULL, 'LDS', NULL, NULL, 'passenger', 0, NULL, NULL, 0, NULL, '2L30', 1)`,
  ).run(RID);
  const call = db.prepare(
    `INSERT INTO calls (rid, tiploc, crs, seq, is_passing, cancelled, std, wtd, atd, live_kind, updated_at)
     VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, 'working', 1)`,
  );
  call.run(RID, "SHEFFLD", "SHF", 0, "20:02", "20:02", "20:03");
  call.run(RID, "MEADWHL", "MHS", 1, "20:08", "20:08", null);
  call.run(RID, "LEEDS", "LDS", 2, "20:40", "20:40", null);
  db.close();
  return dir;
}

const frame = (type, body) => ({ header: { msg_type: type, msg_queue_timestamp: String(Date.now()) }, body });
const send = (dir, type, body) => applyTrustFrame(dir, frame(type, body), DAY);
const activate = (dir, trainId) => send(dir, "0001", { train_id: trainId, train_uid: "L89766", toc_id: "24" });
// A TRUST cancel message always names a location, whether the cancel is in whole or en route.
const cancelWhole = (dir, trainId) =>
  send(dir, "0002", { train_id: trainId, toc_id: "24", loc_stanox: "25316", canx_reason_code: "JK", canx_type: "ON CALL" });
const cancelEnRoute = (dir, trainId) =>
  send(dir, "0002", { train_id: trainId, toc_id: "24", loc_stanox: "25316", canx_reason_code: "JK", canx_type: "EN ROUTE" });
const reinstate = (dir, trainId) => send(dir, "0005", { train_id: trainId, toc_id: "24" });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const heal = (dir) => {
  const db = openDayDb(dir, DAY);
  try {
    healTrustCancellations(db, dir);
  } finally {
    db.close();
  }
};

/** What the service reads as, the way the API builds it: the service, and each call's cancelled-at-stop and reason. */
function read(dir) {
  const db = openDayDb(dir, DAY);
  try {
    const svc = db.prepare(`SELECT cancelled, cancel_reason FROM services WHERE rid = ?`).get(RID);
    const calls = db.prepare(`SELECT tiploc, cancelled, atd, ata, atp FROM calls WHERE rid = ? ORDER BY seq`).all(RID);
    const stops = calls.map((c) => ({ tpl: c.tiploc, slot: "IP", ...cancellationForCall(c, svc.cancelled, svc.cancel_reason) }));
    return { svc: { ...svc }, stops, fields: serviceCancellationFields(svc, stops) };
  } finally {
    db.close();
  }
}

test("a service cancelled in whole, then reinstated by a message, runs again, and a later cancel still takes", async () => {
  const dir = setup();
  activate(dir, OLD_TRAIN);
  cancelWhole(dir, OLD_TRAIN);
  const cancelled = read(dir);
  assert.equal(cancelled.fields.cancelled, true);
  assert.equal(cancelled.fields.cancellation.reason, trustReasonText("JK"), "the cause in words");
  assert.equal(cancelled.stops[1].cancelledAtStop, true, "calls still to be served are cancelled");
  assert.equal(cancelled.stops[0].cancelledAtStop, false, "a call that already has an actual stays as it ran");

  await wait(5);
  reinstate(dir, OLD_TRAIN);
  heal(dir);
  const back = read(dir);
  assert.equal(back.fields.cancelled, false);
  assert.equal(back.fields.cancellation, null);
  assert.equal(back.stops.some((s) => s.cancelledAtStop), false, "no call is left cancelled");

  await wait(5);
  cancelWhole(dir, OLD_TRAIN);
  heal(dir);
  assert.equal(read(dir).fields.cancelled, true, "cancelled again after being reinstated");
});

test("a service cancelled in whole and activated again as a new train is reinstated, even with no record of the first train", async () => {
  const dir = setup();
  // The first train was cancelled without its activation having been seen, as on 2 December for L89766.
  cancelWhole(dir, OLD_TRAIN);
  assert.equal(read(dir).fields.cancelled, true);
  await wait(5);
  activate(dir, NEW_TRAIN);
  assert.equal(read(dir).fields.cancelled, false, "the new activation reinstates it");
  heal(dir);
  assert.equal(read(dir).fields.cancelled, false, "and the heal does not cancel it back");
  // The new train is then cancelled: that one stands.
  await wait(5);
  cancelWhole(dir, NEW_TRAIN);
  heal(dir);
  assert.equal(read(dir).fields.cancelled, true, "a cancel after the new activation is kept");
});

test("a train cancelled en route is part cancelled from that point, and reinstating it brings every call back", async () => {
  const dir = setup();
  activate(dir, OLD_TRAIN);
  cancelEnRoute(dir, OLD_TRAIN);
  const part = read(dir);
  assert.equal(part.fields.cancelled, false, "the service itself still runs");
  assert.equal(part.fields.partiallyCancelled, true);
  assert.equal(part.stops[0].cancelledAtStop, false, "Sheffield ran");
  assert.equal(part.stops[1].cancelledAtStop, true, "Meadowhall, where it was cancelled from, is cancelled");
  assert.equal(part.stops[2].cancelledAtStop, true, "and so is Leeds");
  assert.equal(part.stops[2].cancelReasonAtStop.reason, `Cancelled en route: ${trustReasonText("JK")}`);
  assert.equal(part.stops[2].cancelReasonAtStop.code, "JK");
  assert.match(part.svc.cancel_reason, /^TRUST:0002:JK@MEADWHL$/);

  heal(dir);
  assert.equal(read(dir).fields.partiallyCancelled, true, "the heal keeps a part cancel");

  await wait(5);
  reinstate(dir, OLD_TRAIN);
  heal(dir);
  const back = read(dir);
  assert.equal(back.fields.partiallyCancelled, false);
  assert.equal(back.stops.some((s) => s.cancelledAtStop), false, "every call is back");
  assert.equal(back.svc.cancel_reason, null);
});

test("a train cancelled en route and then activated again as a new train is brought back", async () => {
  const dir = setup();
  activate(dir, OLD_TRAIN);
  cancelEnRoute(dir, OLD_TRAIN);
  assert.equal(read(dir).fields.partiallyCancelled, true);
  await wait(5);
  activate(dir, NEW_TRAIN);
  const back = read(dir);
  assert.equal(back.fields.partiallyCancelled, false);
  assert.equal(back.stops.some((s) => s.cancelledAtStop), false);
  heal(dir);
  assert.equal(read(dir).fields.partiallyCancelled, false, "the heal does not part cancel it again");
});

test("a part cancel can be followed by a whole cancel, and reinstating clears whichever came last", async () => {
  const dir = setup();
  activate(dir, OLD_TRAIN);
  cancelEnRoute(dir, OLD_TRAIN);
  await wait(5);
  cancelWhole(dir, OLD_TRAIN);
  const whole = read(dir);
  assert.equal(whole.fields.cancelled, true, "the later whole cancel stands");
  await wait(5);
  reinstate(dir, OLD_TRAIN);
  heal(dir);
  const back = read(dir);
  assert.equal(back.fields.cancelled, false);
  assert.equal(back.stops.some((s) => s.cancelledAtStop), false);
});

test("a first activation, or the same train activated twice, is not a reinstatement", async () => {
  const dir = setup();
  activate(dir, OLD_TRAIN);
  assert.equal(read(dir).fields.cancelled, false);
  cancelWhole(dir, OLD_TRAIN);
  await wait(5);
  activate(dir, OLD_TRAIN);
  assert.equal(read(dir).fields.cancelled, true, "the cancelled train sent again does not undo its cancel");
});

test("a change of origin cancels the calls before the new origin that never ran, and leaves the service part cancelled", () => {
  const dir = setup();
  const db = openDayDb(dir, DAY);
  db.prepare(`UPDATE calls SET atd = NULL WHERE rid = ? AND tiploc = 'SHEFFLD'`).run(RID);
  db.close();
  activate(dir, OLD_TRAIN);
  send(dir, "0006", { train_id: OLD_TRAIN, toc_id: "24", loc_stanox: "25316", reason_code: "OC" });
  const after = read(dir);
  assert.equal(after.stops[0].cancelledAtStop, true, "the stop before the new origin is cancelled");
  assert.equal(after.stops[1].cancelledAtStop, false, "the new origin runs");
  assert.equal(after.stops[2].cancelledAtStop, false);
  assert.equal(after.fields.cancelled, false);
  assert.equal(after.fields.partiallyCancelled, true);
});

test("a change of origin leaves a call the train did reach", () => {
  const dir = setup();
  activate(dir, OLD_TRAIN);
  send(dir, "0006", { train_id: OLD_TRAIN, toc_id: "24", loc_stanox: "25316", reason_code: "OC" });
  assert.equal(read(dir).stops[0].cancelledAtStop, false, "Sheffield already has a departure");
});

test("a change of origin also cancels a duplicate row for an earlier stop, and a heal applies it to rows that arrive later", () => {
  const dir = setup();
  const db = openDayDb(dir, DAY);
  db.prepare(`UPDATE calls SET atd = NULL WHERE rid = ? AND tiploc = 'SHEFFLD'`).run(RID);
  db.close();
  activate(dir, OLD_TRAIN);
  send(dir, "0006", { train_id: OLD_TRAIN, toc_id: "24", loc_stanox: "25316", reason_code: "OC" });
  // A later schedule write adds a second row for Sheffield, far down the sequence.
  const later = openDayDb(dir, DAY);
  later
    .prepare(`INSERT INTO calls (rid, tiploc, crs, seq, is_passing, cancelled, std, wtd, live_kind, updated_at) VALUES (?, 'SHEFFLD', 'SHF', 9, 0, 0, '20:02', '20:02', 'working', 1)`)
    .run(RID);
  later.close();
  heal(dir);
  const check = openDayDb(dir, DAY);
  const rows = check.prepare(`SELECT seq, cancelled FROM calls WHERE rid = ? AND tiploc = 'SHEFFLD' ORDER BY seq`).all(RID);
  check.close();
  assert.deepEqual(rows.map((r) => Number(r.cancelled)), [1, 1]);
});
