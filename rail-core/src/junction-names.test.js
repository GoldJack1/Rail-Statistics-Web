import assert from "node:assert/strict";
import test from "node:test";
import { isJunctionName } from "./junction-names.js";

test("a name that says junction is a junction", () => {
  for (const name of ["Apperley Junction", "Leeds East Junction.", "Leeds West Junction", "Marsh Lane Junction Leeds", "Dryclough Jn", "Milner Royd Jcn", "Colton JCT"]) {
    assert.equal(isJunctionName(name), true, name);
  }
});

test("a station, a signal, a siding or a depot is not", () => {
  for (const name of ["Leeds", "Leeds Sig L3694", "Neville Hill Up Sidings", "Neville Hill Depot (Ews)", "Neville Hill Up Sdgs Gbrf", "Liverpool Leeds St", "Whitehall Junction Sidings", "Jnana Road"]) {
    assert.equal(isJunctionName(name), false, name);
  }
  assert.equal(isJunctionName(undefined), false);
  assert.equal(isJunctionName(""), false);
});
