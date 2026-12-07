import assert from "node:assert/strict";
import { test } from "node:test";
import { tocFromTrustId } from "./toc-ids.js";

test("TRUST operator numbers name the operator that runs the train", () => {
  assert.equal(tocFromTrustId("61"), "GR"); // LNER empties were showing as West Midlands Railway
  assert.equal(tocFromTrustId("29"), "LM");
  assert.equal(tocFromTrustId("65"), "VT");
  assert.equal(tocFromTrustId("05"), "ZZ");
});

test("a number shared by several operators is left for the timetable to say", () => {
  assert.equal(tocFromTrustId("88"), null);
  assert.equal(tocFromTrustId("06"), null);
  assert.equal(tocFromTrustId("gr"), "GR");
});
