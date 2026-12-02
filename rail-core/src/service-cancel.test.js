import test from "node:test";
import assert from "node:assert/strict";
import { cancellationForCall, cancellationReason, serviceCancellationFields } from "./service-cancel.js";
import { delayReasonObject, trustReasonText } from "./reason-codes.js";

test("a cancelled service marks only calls that have not been recorded", () => {
  const ran = cancellationForCall({ atd: "12:30", cancelled: 0 }, 1, "TRUST:0002:I8");
  const ahead = cancellationForCall({ etd: "13:28", cancelled: 0 }, 1, "TRUST:0002:I8");
  assert.equal(ran.cancelledAtStop, false);
  assert.equal(ahead.cancelledAtStop, true);
  assert.deepEqual(ahead.cancelReasonAtStop, { source: "ts", reason: trustReasonText("I8"), code: "I8" });
});

test("a running service stays clear unless the call itself is cancelled", () => {
  assert.equal(cancellationForCall({ etd: "13:28", cancelled: 0 }, 0, null).cancelledAtStop, false);
  const own = cancellationForCall({ etd: "13:28", cancelled: 1 }, 0, "Cancelled at Leeds");
  assert.equal(own.cancelledAtStop, true);
  assert.equal(own.cancelReasonAtStop.reason, "Cancelled at Leeds");
});

test("partial cancellation is only set when the service itself is still running", () => {
  const stops = [
    { slot: "OR", cancelledAtStop: false },
    { slot: "IP", cancelledAtStop: true },
    { slot: "PP", cancelledAtStop: true },
  ];
  assert.equal(serviceCancellationFields({ cancelled: 0 }, stops).partiallyCancelled, true);
  const whole = serviceCancellationFields({ cancelled: 1, cancel_reason: "TRUST:0002:I8" }, stops);
  assert.equal(whole.cancelled, true);
  assert.equal(whole.partiallyCancelled, false);
  assert.equal(whole.cancellation.reason, trustReasonText("I8"), "the cause in words, not just \"Cancelled\"");
  assert.equal(whole.cancellation.code, "I8");
});

test("an en-route TRUST reason names the code without hiding the stored location", () => {
  const shown = serviceCancellationFields(
    { cancelled: 0, cancel_reason: "TRUST:0002:I8@NTR" },
    [{ slot: "IP", cancelledAtStop: true }],
  );
  assert.equal(shown.cancelled, false);
  assert.equal(shown.partiallyCancelled, true);
  assert.equal(shown.cancellation, null);
});

test("a cancellation reason is put in words, and an unknown code still reads as a cancellation", () => {
  assert.deepEqual(cancellationReason("TRUST:0002:JK"), { source: "ts", reason: "Flooding not due to exceptional weather", code: "JK" });
  assert.deepEqual(cancellationReason("TRUST:0002:PD@YORK"), { source: "ts", reason: "Cancelled en route: System generated cancellation", code: "PD" });
  assert.deepEqual(cancellationReason("TRUST:0002:QQ"), { source: "ts", reason: "Cancelled", code: "QQ" }, "a code not in the list");
  assert.deepEqual(cancellationReason("TRUST:0002"), { source: "ts", reason: "Cancelled" });
  assert.deepEqual(cancellationReason("Points failure"), { source: "ts", reason: "Points failure" });
  assert.equal(cancellationReason("DARWIN:100").source, "darwin");
  assert.equal(cancellationReason("DARWIN:100").code, "100");
});

test("a stored delay reason becomes an object with wording", () => {
  assert.equal(delayReasonObject(""), null);
  assert.equal(delayReasonObject(null), null);
  assert.deepEqual(delayReasonObject("JK"), { source: "ts", reason: "Flooding not due to exceptional weather", code: "JK" });
  assert.deepEqual(delayReasonObject("Late running stock"), { source: "ts", reason: "Late running stock" });
  const darwin = delayReasonObject("507");
  assert.equal(darwin.source, "darwin");
  assert.equal(darwin.code, "507");
  assert.ok(darwin.reason.length > 10, "a number is never the whole message");
});
