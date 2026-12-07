import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildNrDays, fingerprintNrDays } from "./build-nr-days.js";
import { loadJsonWorkings } from "./cif-overlay.js";
import { openCatalog, openDayDb } from "./db.js";
import { isWorkingPass, publicJourneyEnds } from "./journey-order.js";
import { daysToRebuild, publishDay } from "./refresh-future-timetable.js";

function schedule(uid, extra = {}, segment = {}, platform = "1") {
  return {
    JsonScheduleV1: {
      CIF_train_uid: uid,
      CIF_stp_indicator: "P",
      train_status: "P",
      atoc_code: "NT",
      schedule_start_date: "2026-12-01",
      schedule_end_date: "2027-01-31",
      schedule_days_runs: "1111111",
      ...extra,
      schedule_segment: {
        signalling_id: "2J24",
        CIF_train_category: "OO",
        CIF_power_type: "DMU",
        CIF_timing_load: "S",
        CIF_speed: "075",
        CIF_train_class: "S",
        CIF_reservations: "S",
        CIF_train_service_code: "12349820",
        ...segment,
        schedule_location: [
          { tiploc_code: "AAA", departure: "1000", public_departure: "1000", platform },
          { tiploc_code: "JCN", pass: "1005H", public_departure: "0000", line: "FL", path: "SL" },
          { tiploc_code: "BBB", arrival: "1010", public_arrival: "1010", pathing_allowance: "2" },
        ],
      },
    },
  };
}

function association(main, assoc, extra = {}) {
  return {
    JsonAssociationV1: {
      main_train_uid: main,
      assoc_train_uid: assoc,
      assoc_start_date: "2026-12-01T00:00:00Z",
      assoc_end_date: "2027-01-31T00:00:00Z",
      assoc_days: "1111111",
      category: "NP",
      date_indicator: "S",
      location: "BBB",
      CIF_stp_indicator: "P",
      ...extra,
    },
  };
}

const cancel = { CIF_stp_indicator: "C", schedule_start_date: "2026-12-15", schedule_end_date: "2026-12-15" };

function fixture(records) {
  const dir = mkdtempSync(join(tmpdir(), "nr-days-"));
  const file = join(dir, "toc-full.json");
  writeFileSync(file, records.map((r) => JSON.stringify(r)).join("\n"));
  const catalog = openCatalog(dir);
  catalog.prepare("INSERT OR REPLACE INTO tiploc (tiploc, crs, name) VALUES (?, ?, ?)").run("AAA", "AAA", "Alpha");
  catalog.prepare("INSERT OR REPLACE INTO tiploc (tiploc, crs, name) VALUES (?, ?, ?)").run("BBB", "BBB", "Bravo");
  catalog.close();
  return { dir, file, out: join(dir, "out") };
}

const records = [
  schedule("P00001"),
  { JsonScheduleV1: { CIF_train_uid: "P00001", ...cancel, schedule_days_runs: "1111111" } },
  schedule("P00002"),
  schedule("P00002", { ...cancel, CIF_stp_indicator: "O" }, {}, "9"),
  schedule("F00003", { train_status: "2", CIF_stp_indicator: "N", atoc_code: "ZZ" }, { signalling_id: "6M45", CIF_train_category: "B4" }),
  schedule("P00004"),
  association("P00002", "P00004"),
  association("F00003", "P00004", { category: "JJ", date_indicator: "N" }),
  association("P00001", "P00004", { category: "VV" }),
];

test("a day built from Network Rail's file honours cancellations and overlays and keeps the detail", async () => {
  const { dir, file, out } = fixture(records);
  try {
    await buildNrDays({ file, ymds: ["2026-12-15", "2026-12-16"], outDir: out, dataDir: dir });
    const db = openDayDb(out, "2026-12-15");
    const uids = db.prepare("SELECT uid FROM services ORDER BY uid").all().map((r) => r.uid);
    assert.deepEqual(uids, ["F00003", "P00002", "P00004"]);

    const passenger = db.prepare("SELECT * FROM services WHERE uid = 'P00002'").get();
    assert.equal(passenger.service_type, "passenger");
    assert.equal(passenger.destination_name, "Bravo");
    assert.equal(passenger.updated_at, 1);
    const profile = JSON.parse(passenger.schedule_json);
    assert.equal(profile.speed, "75");
    assert.equal(profile.tsc, "12349820");
    assert.equal(profile.seating, "S");
    assert.equal(profile.category, "OO");
    assert.deepEqual(profile.allowances, [{ tiploc: "BBB", pathing: "2", engineering: null, performance: null }]);

    const calls = db.prepare("SELECT * FROM calls WHERE rid = ? ORDER BY seq").all(passenger.rid);
    assert.equal(calls[0].platform, "9");
    assert.equal(calls[1].is_passing, 1);
    assert.equal(calls[1].wtp, "10:05½");
    assert.equal(calls[1].path, "SL");
    assert.equal(calls[1].line, "FL");

    assert.equal(db.prepare("SELECT service_type FROM services WHERE uid = 'F00003'").get().service_type, "freight");

    const links = db
      .prepare("SELECT main_rid, assoc_rid, category FROM associations ORDER BY main_rid, category")
      .all()
      .map((r) => `${r.category} ${r.main_rid} ${r.assoc_rid}`);
    // The cancelled train keeps no split; the next-day join is written on both days.
    assert.deepEqual(links, [
      "JJ 20261214F00003 20261215P00004",
      "JJ 20261215F00003 20261216P00004",
      "NP 20261215P00002 20261215P00004",
    ]);
    db.close();
    const next = openDayDb(out, "2026-12-16");
    assert.ok(next.prepare("SELECT 1 FROM associations WHERE assoc_rid = '20261216P00004' AND category = 'JJ'").get());
    assert.ok(next.prepare("SELECT 1 FROM services WHERE uid = 'P00001'").get());
    next.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("publishing a new build drops associations that no longer apply", async () => {
  const { dir, file, out } = fixture(records);
  try {
    const live = openDayDb(dir, "2026-12-15");
    live.exec(`INSERT INTO associations VALUES ('20261215OLD001','20261215OLD002','VV','BBB','OLD001','OLD002',0,0,1796000000000);
      INSERT INTO associations VALUES ('202612150000001','202612150000002','VV','BBB',NULL,NULL,0,0,1796000000000);`);
    await buildNrDays({ file, ymds: ["2026-12-15"], outDir: out, dataDir: dir });
    assert.equal(publishDay(live, join(out, "day-2026-12-15.sqlite"), "2026-12-15").published, true);
    const mains = live.prepare("SELECT main_rid FROM associations ORDER BY main_rid").all().map((r) => r.main_rid);
    assert.ok(!mains.includes("20261215OLD001"), "stale timetable association removed");
    assert.ok(mains.includes("202612150000001"), "live feed association kept");
    live.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the same-day overlay is told which trains are cancelled", async () => {
  const { dir, file } = fixture(records);
  try {
    const workings = await loadJsonWorkings(file, "2026-12-15");
    assert.deepEqual([...workings.cancelled], ["P00001"]);
    assert.equal(workings.get("P00001").runsOnYmd, false);
    const freight = workings.get("F00003");
    assert.equal(freight.runsOnYmd, true);
    assert.equal(freight.trainStatus, "F");
    assert.equal(freight.toc, "ZZ");
    assert.equal(freight.category, "B4");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a freight train runs from yard to yard, even where the yards have no CRS", () => {
  const calls = [
    { tiploc: "YARD", crs: null, seq: 0, is_passing: 0, wtd: "12:22" },
    { tiploc: "TOWN", crs: "TWN", seq: 1, is_passing: 0, wta: "12:54", wtd: "13:00" },
    { tiploc: "DEPOT", crs: null, seq: 2, is_passing: 0, wta: "18:29" },
  ];
  const { origin, dest } = publicJourneyEnds(calls);
  assert.equal(origin.tiploc, "YARD");
  assert.equal(dest.tiploc, "DEPOT");
  assert.equal(isWorkingPass(calls[0]), false);
});

test("only dates whose trains changed are rebuilt, and Sundays rebuild everything", async () => {
  const dir = mkdtempSync(join(tmpdir(), "nr-fingerprint-"));
  const write = (name, records) => {
    const file = join(dir, name);
    writeFileSync(file, records.map((r) => JSON.stringify(r)).join("\n"));
    return file;
  };
  const ymds = ["2026-12-14", "2026-12-15", "2026-12-16"];
  const base = [schedule("A00001"), schedule("A00002"), association("A00001", "A00002")];
  const oneDay = { CIF_stp_indicator: "O", schedule_start_date: "2026-12-16", schedule_end_date: "2026-12-16" };
  const before = await fingerprintNrDays(write("a.json", base), ymds);
  const reordered = await fingerprintNrDays(write("b.json", [base[1], base[0], base[2]]), ymds);
  assert.deepEqual([...reordered], [...before]);
  const changed = write("c.json", [...base, schedule("A00001", oneDay, {}, "4")]);
  const after = await fingerprintNrDays(changed, ymds);
  assert.deepEqual(ymds.filter((ymd) => after.get(ymd) !== before.get(ymd)), ["2026-12-16"]);

  // Dates that are not next to each other still build, each with its own joins.
  const built = await buildNrDays({ file: changed, ymds: ["2026-12-14", "2026-12-16"], outDir: join(dir, "stage"), dataDir: dir });
  assert.deepEqual(built.map((d) => `${d.ymd} ${d.trains} ${d.associations}`), ["2026-12-14 2 1", "2026-12-16 2 1"]);

  const live = join(dir, "live");
  const db = openDayDb(live, "2026-12-14");
  publishDay(db, join(dir, "stage", "day-2026-12-14.sqlite"), "2026-12-14", before.get("2026-12-14"));
  db.close();
  const pick = (today, extra) => daysToRebuild(live, ["2026-12-14", "2026-12-15"], before, { today, ...extra });
  assert.deepEqual(pick("2026-12-08"), ["2026-12-15"]);
  assert.deepEqual(pick("2026-12-13"), ["2026-12-14", "2026-12-15"]);
  assert.deepEqual(pick("2026-12-08", { full: true }), ["2026-12-14", "2026-12-15"]);
});
