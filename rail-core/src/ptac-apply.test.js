import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "path";
import { openCatalog } from "./db.js";
import { applyPtacUnit, consistFromOrigin, lookupConsist, lookupConsistsForServices, lookupConsistsForUids, replayPtac, vehicleCountAtBoardCall } from "./ptac-apply.js";
import { parsePtacMessage } from "./parse-ptac.js";

const SAMPLE_XML = `<?xml version="1.0"?>
<PassengerTrainConsistMessage>
  <TrainOperationalIdentification>
    <TransportOperationalIdentifiers>
      <Company>9925</Company>
      <Core>1P90G24937</Core>
      <StartDate>2026-09-30</StartDate>
    </TransportOperationalIdentifiers>
  </TrainOperationalIdentification>
  <OperationalTrainNumberIdentifier>
    <OperationalTrainNumber>1P90</OperationalTrainNumber>
  </OperationalTrainNumberIdentifier>
  <Allocation>
    <TrainOriginLocation>
      <LocationSubsidiaryIdentification>
        <LocationSubsidiaryCode>LEEDS</LocationSubsidiaryCode>
      </LocationSubsidiaryIdentification>
    </TrainOriginLocation>
    <TrainOriginDateTime>2026-09-30T10:00:00</TrainOriginDateTime>
    <ResourceGroup>
      <ResourceGroupId>185111</ResourceGroupId>
      <FleetId>185</FleetId>
      <Vehicle>
        <VehicleId>18511101</VehicleId>
        <ResourcePosition>1</ResourcePosition>
      </Vehicle>
    </ResourceGroup>
  </Allocation>
</PassengerTrainConsistMessage>`;

test("PTAC parser yields join key and unit id from S506 XML", () => {
  const parsed = parsePtacMessage({ bytes: SAMPLE_XML });
  assert.equal(parsed.headcode, "1P90");
  assert.equal(parsed.uid, "G24937");
  assert.equal(parsed.originTpl, "LEEDS");
  assert.equal(parsed.originHHMM, "10:00");
  assert.deepEqual(parsed.unitIds, ["185111"]);
  assert.equal(parsed.operatingDay, "2026-09-30");
});

test("PTAC persist is UID+SSD and does not need a service row", () => {
  const dir = mkdtempSync(join(tmpdir(), "ptac-"));
  const cat = openCatalog(dir);
  const parsed = parsePtacMessage({ bytes: SAMPLE_XML });
  const out = applyPtacUnit(cat, {
    unit_id: "185111",
    core: parsed.core,
    uid: parsed.uid,
    operating_day: parsed.operatingDay,
    headcode: parsed.headcode,
    originTpl: parsed.originTpl,
    originHHMM: parsed.originHHMM,
    json: parsed.json,
  });
  assert.equal(out.ok, true);
  assert.equal(out.uid, "G24937");
  const row = lookupConsist(cat, { uid: "G24937", ssd: "2026-09-30", originHHMM: "10:00" });
  assert.ok(row);
  assert.equal(JSON.parse(row.unit_ids)[0], "185111");
  assert.equal(replayPtac(), 0);
  cat.close();
});

test("a Darwin numeric uid finds the CIF diagram on a past board", () => {
  const dir = mkdtempSync(join(tmpdir(), "ptac-alias-"));
  const cat = openCatalog(dir);
  applyPtacUnit(cat, {
    unit_id: "390124",
    uid: "W34049",
    operating_day: "2026-10-30",
    headcode: "9G46",
    originTpl: "EUSTON",
    originHHMM: "21:06",
    json: { allocations: [{ allocationOrigin: { tiploc: "EUSTON" }, allocationOriginDateTime: "21:06", allocationDestination: { tiploc: "WVRMPTN" }, allocationDestinationDateTime: "23:10", resourceGroups: [{ unitId: "390124" }] }] },
  });
  const row = lookupConsist(cat, { uid: "8734049", ssd: "2026-10-30" });
  assert.equal(row.uid, "W34049");
  const board = lookupConsistsForUids(cat, "2026-10-30", ["8734049", "Y80935"]);
  assert.equal(JSON.parse(board.get("8734049").unit_ids)[0], "390124");
  assert.equal(board.get("Y80935"), undefined);
  cat.close();
});

test("PTAC EndOfDayMiles is stored per diagram day", () => {
  const dir = mkdtempSync(join(tmpdir(), "ptac-miles-"));
  const cat = openCatalog(dir);
  applyPtacUnit(cat, {
    unit_id: "185111",
    uid: "G24937",
    operating_day: "2026-09-30",
    json: { allocations: [{ resourceGroups: [{ unitId: "185111", endOfDayMiles: 40122 }] }] },
  });
  applyPtacUnit(cat, {
    unit_id: "185111",
    uid: "G24938",
    operating_day: "2026-10-01",
    json: { allocations: [{ resourceGroups: [{ unitId: "185111", endOfDayMiles: 40210 }] }] },
  });
  const json = JSON.parse(cat.prepare(`SELECT json FROM units WHERE unit_id = ?`).get("185111").json);
  assert.equal(json.mileageByDate["2026-09-30"], 40122);
  assert.equal(json.mileageByDate["2026-10-01"], 40210);
  assert.equal(json.last_end_of_day_miles, 40210);
  cat.close();
});

test("two diagrams same unit keep separate consist JSON", () => {
  const dir = mkdtempSync(join(tmpdir(), "ptac-two-"));
  const cat = openCatalog(dir);
  applyPtacUnit(cat, {
    unit_id: "185111",
    uid: "G24937",
    operating_day: "2026-09-30",
    headcode: "1P90",
    originHHMM: "10:00",
    json: { core: "a", allocations: [{ diagramNo: "A" }] },
  });
  applyPtacUnit(cat, {
    unit_id: "185111",
    uid: "G24999",
    operating_day: "2026-09-30",
    headcode: "1P91",
    originHHMM: "12:00",
    json: { core: "b", allocations: [{ diagramNo: "B" }] },
  });
  const a = lookupConsist(cat, { uid: "G24937", ssd: "2026-09-30" });
  const b = lookupConsist(cat, { uid: "G24999", ssd: "2026-09-30" });
  assert.equal(JSON.parse(a.json).allocations[0].diagramNo, "A");
  assert.equal(JSON.parse(b.json).allocations[0].diagramNo, "B");
  cat.close();
});

test("PTAC unit_ids follow the latest diagram and drop detached units", () => {
  const dir = mkdtempSync(join(tmpdir(), "ptac-drop-"));
  const cat = openCatalog(dir);
  const three = {
    allocations: [
      { resourceGroups: [{ unitId: "185128" }] },
      { resourceGroups: [{ unitId: "185129" }] },
      { resourceGroups: [{ unitId: "185130" }] },
    ],
  };
  const two = {
    allocations: [
      { resourceGroups: [{ unitId: "185128" }] },
      { resourceGroups: [{ unitId: "185129" }] },
    ],
  };
  applyPtacUnit(cat, {
    unit_id: "185130",
    uid: "G16307",
    operating_day: "2026-10-02",
    headcode: "1P23",
    originHHMM: "11:30",
    json: three,
  });
  applyPtacUnit(cat, {
    unit_id: "185128",
    uid: "G16307",
    operating_day: "2026-10-02",
    headcode: "1P23",
    originHHMM: "11:30",
    json: two,
  });
  const row = lookupConsist(cat, { uid: "G16307", ssd: "2026-10-02", originHHMM: "11:30" });
  assert.deepEqual(JSON.parse(row.unit_ids), ["185128", "185129"]);
  cat.close();
});

test("a continuation keeps the unit that starts at its origin", () => {
  const doc = {
    allocations: [
      {
        allocationOrigin: { tiploc: "REDCARC" },
        allocationOriginDateTime: "2026-11-03T10:58:00",
        allocationDestination: { tiploc: "YORK" },
        allocationDestinationDateTime: "2026-11-03T12:18:00",
        resourceGroups: [{ unitId: "185117", vehicles: [{ vehicleId: "1" }, { vehicleId: "2" }, { vehicleId: "3" }] }],
      },
      {
        allocationOrigin: { tiploc: "YORK" },
        allocationOriginDateTime: "2026-11-03T12:20:00",
        allocationDestination: { tiploc: "MNCRIAP" },
        allocationDestinationDateTime: "2026-11-03T14:08:00",
        resourceGroups: [{ unitId: "185109", vehicles: [{ vehicleId: "4" }, { vehicleId: "5" }, { vehicleId: "6" }] }],
      },
    ],
  };
  const kept = consistFromOrigin(doc, { tiploc: "YORK", hhmm: "12:20" });
  assert.deepEqual(
    kept.allocations.map((a) => a.resourceGroups[0].unitId),
    ["185109"],
  );
});

test("PTAC parser keeps locomotive-hauled set codes such as NL16 (class 91 + Mk4)", () => {
  const xml = SAMPLE_XML
    .replace("<Company>9925</Company>", "<Company>9980</Company>")
    .replace("1P90G24937", "1N09C02040")
    .replace("<OperationalTrainNumber>1P90</OperationalTrainNumber>", "<OperationalTrainNumber>1N09</OperationalTrainNumber>")
    .replace("<ResourceGroupId>185111</ResourceGroupId>", "<ResourceGroupId>NL16</ResourceGroupId>")
    .replace("<FleetId>185</FleetId>", "<FleetId>G91/M</FleetId>");
  const parsed = parsePtacMessage({ bytes: xml });
  assert.deepEqual(parsed.unitIds, ["NL16"]);
  assert.equal(parsed.uid, "C02040");
  assert.equal(parsed.headcode, "1N09");
});

test("PTAC parser still rejects junk resource group ids", () => {
  for (const bad of ["", "AB", "NL", "has space1", "A-1234", "x".repeat(11) + "1"]) {
    const xml = SAMPLE_XML.replace("<ResourceGroupId>185111</ResourceGroupId>", `<ResourceGroupId>${bad}</ResourceGroupId>`);
    assert.deepEqual(parsePtacMessage({ bytes: xml }).unitIds, [], `should reject ${JSON.stringify(bad)}`);
  }
});

test("vehicleCountAtBoardCall counts each vehicle of the units on the train once", () => {
  const veh = (ids) => ids.map((vehicleId) => ({ vehicleId }));
  const row = {
    json: JSON.stringify({
      allocations: [
        {
          allocationOrigin: { tiploc: "ABRDEEN" },
          allocationOriginDateTime: "2026-11-17T11:00:00",
          allocationDestination: { tiploc: "GLGQHL" },
          allocationDestinationDateTime: "2026-11-17T14:00:00",
          resourceGroups: [{ unitId: "HA01", vehicles: veh(["43031", "42004", "42561", "42046", "42009", "43012", "43012"]) }],
        },
      ],
    }),
  };
  assert.equal(vehicleCountAtBoardCall(row, { tiploc: "ABRDEEN", hhmm: "11:00", movement: "departure" }), 6);
  assert.equal(vehicleCountAtBoardCall({ json: "{}" }), null);
});

test("an allocation only counts on the date its train starts", () => {
  const cat = openCatalog(mkdtempSync(join(tmpdir(), "consist-dates-")));
  cat
    .prepare(`INSERT INTO consists VALUES ('C32513', '2026-12-07', '14:00', '2S00', 'LEEDS', '["331002"]', '{}', 0)`)
    .run();
  assert.equal(lookupConsist(cat, { uid: "C32513", ssd: "2026-12-08" }), null);
  assert.equal(lookupConsist(cat, { uid: "C32513", ssd: "2026-12-06" }), null);
  const board = lookupConsistsForServices(cat, "2026-12-07", [
    { rid: "20261208C32513", uid: "C32513" },
    { rid: "20261207C32513", uid: "C32513" },
  ]);
  assert.deepEqual([...board.keys()], ["20261207C32513"]);
});
