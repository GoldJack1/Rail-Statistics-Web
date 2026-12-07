import { test } from "node:test";
import assert from "node:assert/strict";
import { formatTiplocName, tidyStationName } from "./tiploc-names.js";

const hints = [
  { tiploc: "LEEDS", name: "Leeds" },
  { tiploc: "APERLYB", name: "Apperley Bridge" },
  { tiploc: "SHPY", name: "Shipley" },
];

test("does not rename Menston to Otley via a shared prefix", () => {
  const menstonHints = [
    { tiploc: "MENSTON", name: "Menston" },
    { tiploc: "MENSTOB", name: "Otley (Bus Station)" },
  ];
  assert.equal(formatTiplocName("MENSTON", "Menston", menstonHints), "Menston");
  assert.equal(formatTiplocName("MENSTON", null, menstonHints), "Menston");
  assert.equal(formatTiplocName("MENSTOB", "Otley (Bus Station)", menstonHints), "Otley (Bus Station)");
});

test("formats junction tiplocs", () => {
  assert.equal(formatTiplocName("LEEDSWJ", null, hints), "Leeds West Junction");
  assert.equal(formatTiplocName("ARMLJCN", null, hints), "Armley Junction");
  assert.equal(formatTiplocName("APERLYJ", null, hints), "Apperley Junction");
  assert.equal(formatTiplocName("SHPYDJN", null, hints), "Shipley Junction");
  assert.equal(formatTiplocName("LEEDSWJ", "Leeds West Junction"), "Leeds West Junction");
  assert.equal(formatTiplocName("LEEDS", "Leeds"), "Leeds");
  assert.equal(formatTiplocName("YORK", "York"), "York");
});

test("Lincoln Central and NaPTAN rail-station suffix", () => {
  assert.equal(formatTiplocName("LINCLNC", "Lincoln"), "Lincoln Central");
  assert.equal(tidyStationName("Lincoln Central Rail Station"), "Lincoln Central");
  assert.equal(formatTiplocName("LVRPLCH", "Liverpool Cntrl (Northern)"), "Liverpool Central");
  assert.equal(tidyStationName("Abbey Wood (Crossrail)"), "Abbey Wood");
  assert.equal(tidyStationName("Paddington Crossrail"), "Paddington");
  assert.equal(formatTiplocName("PADTON", "Paddington (Crossrail)"), "Paddington");
  assert.equal(tidyStationName("Stratford (London) (Crossrail)"), "Stratford (London)");
});

test("a station side tagged (E) or (C) reads as the station", () => {
  assert.equal(formatTiplocName("VICTRIE", "London Victoria (E)"), "London Victoria");
  assert.equal(formatTiplocName("CLPHMJC", "Clapham Junction (C)"), "Clapham Junction");
});
