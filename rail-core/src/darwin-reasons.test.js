import assert from "node:assert/strict";
import test from "node:test";
import { parseDarwinPportXml } from "./darwin-xml.js";

const schedule = (extra, attrs = "") => `<Schedule rid="202612021234567" uid="A12345" trainId="2L30" ssd="2026-12-02" toc="NT" ${attrs}>
  <OR tpl="SHEFFLD" wtd="20:02:00" ptd="20:02" />
  <DT tpl="LEEDS" wta="21:01:00" pta="21:01" />
  ${extra}
</Schedule>`;

test("Darwin's late-running reason code is kept as the service's delay reason", () => {
  const xml = `<TS rid="202612021234567" uid="A12345" ssd="2026-12-02"><LateReason tiploc="MEADWHL" near="false">507</LateReason>
    <Location tpl="SHEFFLD" wtd="20:02:00"><arr at="20:05" /></Location></TS>`;
  const parsed = parseDarwinPportXml(xml);
  assert.ok(parsed.service);
  assert.equal(parsed.service.delay_reason, "507");
  assert.equal(parsed.service.cancel_reason, null);
});

test("Darwin's cancellation reason code marks the service cancelled and is kept by its code", () => {
  const parsed = parseDarwinPportXml(schedule('<cancelReason tiploc="SHEFFLD">100</cancelReason>'));
  assert.equal(parsed.service.cancelled, 1);
  assert.equal(parsed.service.cancel_reason, "DARWIN:100");
});

test("a message with no reason leaves both empty, and a namespace prefix is allowed", () => {
  const plain = parseDarwinPportXml(schedule(""));
  assert.equal(plain.service.cancel_reason, null);
  assert.equal(plain.service.delay_reason, null);
  const prefixed = parseDarwinPportXml(schedule('<ns3:cancelReason tiploc="LEEDS">101</ns3:cancelReason>'));
  assert.equal(prefixed.service.cancel_reason, "DARWIN:101");
});
