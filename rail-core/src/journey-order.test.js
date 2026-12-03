import { test } from "node:test";
import assert from "node:assert/strict";
import { collapseCallsByTiploc, collapseRevisits, dropCifTailAfterPublicTerminus, isWorkingPass, publicCallTime, publicJourneyEnds, recoverBookedPublic, sortCallsByBookedTime, sortCallsByJourneyTime, sortCallsByWttTime } from "./journey-order.js";

test("orders a same-evening run from first time to last", () => {
  const rows = [
    { tiploc: "SCA", seq: 1, sta: "23:16" },
    { tiploc: "MIR", seq: 40, wtp: "21:23" },
    { tiploc: "MLT", seq: 2, std: "22:52" },
    { tiploc: "COT", seq: 41, wtp: "21:35" },
  ];
  assert.deepEqual(
    sortCallsByJourneyTime(rows).map((r) => r.tiploc),
    ["MIR", "COT", "MLT", "SCA"],
  );
});

test("keeps overnight services in running order", () => {
  const rows = [
    { tiploc: "PAD", seq: 9, std: "23:50" },
    { tiploc: "RDG", seq: 0, wtp: "00:20" },
    { tiploc: "OXF", seq: 1, sta: "00:45" },
  ];
  assert.deepEqual(
    sortCallsByJourneyTime(rows).map((r) => r.tiploc),
    ["PAD", "RDG", "OXF"],
  );
});

test("post-midnight public stops stay after evening stops on the railway day", () => {
  const rows = [
    { tiploc: "LIVST", crs: "LIV", seq: 0, std: "21:49" },
    { tiploc: "LEEDS", crs: "LDS", seq: 1, sta: "23:56" },
    { tiploc: "YORK", crs: "YRK", seq: 2, sta: "00:35" },
  ];
  assert.deepEqual(
    sortCallsByJourneyTime(rows).map((r) => r.crs),
    ["LIV", "LDS", "YRK"],
  );
});

test("keeps a sleeper in order past 02:00", () => {
  const rows = [
    { tiploc: "EUS", seq: 0, std: "21:15" },
    { tiploc: "PRE", seq: 1, sta: "00:30" },
    { tiploc: "EDB", seq: 2, sta: "04:40" },
    { tiploc: "INV", seq: 3, sta: "08:37" },
  ];
  assert.deepEqual(
    sortCallsByJourneyTime(rows).map((r) => r.tiploc),
    ["EUS", "PRE", "EDB", "INV"],
  );
});

test("orders a short afternoon service 10:00 to 12:00", () => {
  const rows = [
    { tiploc: "B", seq: 0, std: "11:00" },
    { tiploc: "C", seq: 2, sta: "12:00" },
    { tiploc: "A", seq: 9, std: "10:00" },
  ];
  assert.deepEqual(
    sortCallsByJourneyTime(rows).map((r) => r.tiploc),
    ["A", "B", "C"],
  );
});

test("keeps a junction passed in and then back out", () => {
  const rows = [
    { tiploc: "SHIPLEY", seq: 4, wta: "12:44", wtd: "12:45", path: "DSM", line: "DSM" },
    { tiploc: "SHIPWJ", seq: 5, wtp: "12:46", path: "DM" },
    { tiploc: "SHIPLEY", seq: 8, wta: "13:10", wtd: "13:12", path: "UM", line: "UM" },
    { tiploc: "SHIPWJ", seq: 9, wtp: "13:13", path: "UM" },
    { tiploc: "SHIPLEY", seq: 4, wta: "12:44", wtd: "12:45", ata: "12:44" },
  ];
  const out = collapseRevisits(rows);
  assert.deepEqual(
    out.map((row) => `${row.tiploc}@${row.wtd || row.wtp}`),
    ["SHIPLEY@12:45", "SHIPWJ@12:46", "SHIPLEY@13:12", "SHIPWJ@13:13"],
  );
  assert.equal(out[0].ata, "12:44");
  assert.equal(out[0].path, "DSM");
});

test("collapses the same TIPLOC copied from an adjacent day file", () => {
  const rows = [
    { tiploc: "EUS", seq: 0, std: "21:15" },
    { tiploc: "EDB", seq: 80, sta: "04:40", std: "04:52" },
    { tiploc: "INV", seq: 119, sta: "08:45" },
    { tiploc: "EUS", seq: 0, std: "21:15", ata: "21:16" },
    { tiploc: "EDB", seq: 80, sta: "04:40", std: "04:52" },
    { tiploc: "INV", seq: 119, sta: "08:45" },
  ];
  assert.deepEqual(
    collapseCallsByTiploc(rows).map((r) => r.tiploc),
    ["EUS", "EDB", "INV"],
  );
  assert.equal(collapseCallsByTiploc(rows)[0].ata, "21:16");
});

test("public journey ends ignore a working junction after the last advertised stop", () => {
  const { origin, dest } = publicJourneyEnds([
    { tiploc: "SHF", crs: "SHF", seq: 0, std: "18:45", is_passing: 0 },
    { tiploc: "WKFLDWG", crs: "WKF", seq: 1, sta: "19:21", std: "19:22", is_passing: 0 },
    { tiploc: "LEEDS", crs: "LDS", seq: 2, sta: "19:40", is_passing: 0 },
    { tiploc: "LEEDSWSJ", crs: null, seq: 3, wta: "19:42", is_passing: 0 },
  ]);
  assert.equal(origin.crs, "SHF");
  assert.equal(dest.crs, "LDS");
});

test("a pass after midnight keeps its working time and the train is not cut short", () => {
  const rows = [
    { tiploc: "KNGX", crs: "KGX", seq: 0, std: "00:07", wtd: "00:07", is_passing: 0 },
    { tiploc: "KNGXBEL", crs: null, seq: 1, sta: "00:00", std: "00:00", wtp: "00:09", is_passing: 1 },
    { tiploc: "HAYESAH", crs: "HAY", seq: 2, sta: "00:50", std: "00:50", wtd: "00:50", is_passing: 0 },
    { tiploc: "HTRWAJN", crs: null, seq: 3, sta: "00:00", std: "00:00", wtp: "00:51", is_passing: 1 },
    { tiploc: "RDNGSTN", crs: "RDG", seq: 4, sta: "01:29", wta: "01:29", is_passing: 0 },
  ];
  assert.deepEqual(
    sortCallsByBookedTime(rows).map((r) => r.tiploc),
    ["KNGX", "KNGXBEL", "HAYESAH", "HTRWAJN", "RDNGSTN"],
  );
  assert.equal(isWorkingPass(rows[1]), true);
  assert.deepEqual(
    dropCifTailAfterPublicTerminus(rows).map((r) => r.tiploc),
    ["KNGX", "KNGXBEL", "HAYESAH", "HTRWAJN", "RDNGSTN"],
  );
});

test("a destination arrival keeps the stop when only the departure is 00:00", () => {
  const stop = { tiploc: "KYLEAKN", crs: "KYK", sta: "12:04", std: "00:00", wta: "12:04", wtd: "12:04", is_passing: 0 };
  assert.equal(isWorkingPass(stop), false);
  assert.equal(publicCallTime(stop.sta, stop), "12:04");
});

test("dummy 00:00 public times do not become the destination or reorder the run", () => {
  const rows = [
    { tiploc: "WIGANWL", crs: "WGW", seq: 0, std: "15:49", is_passing: 0 },
    { tiploc: "LEEDSWJ", crs: null, seq: 1, sta: "00:00", std: "00:00", wtp: "18:02", is_passing: 0 },
    { tiploc: "LEEDS", crs: "LDS", seq: 2, sta: "18:04", is_passing: 0 },
  ];
  assert.deepEqual(
    sortCallsByJourneyTime(rows).map((r) => r.tiploc),
    ["WIGANWL", "LEEDSWJ", "LEEDS"],
  );
  const { origin, dest } = publicJourneyEnds(rows);
  assert.equal(origin.crs, "WGW");
  assert.equal(dest.crs, "LDS");
});

test("a rounded stop and its half-minute copy are one call", () => {
  const rows = [
    {
      tiploc: "FITZWLM",
      crs: "FZW",
      seq: 8,
      sta: "12:43",
      std: "12:43",
      wta: "12:42",
      wtd: "12:43",
      wtp: "12:42",
      is_passing: 0,
    },
    {
      tiploc: "FITZWLM",
      crs: "FZW",
      seq: 9,
      sta: "12:43",
      std: "12:43",
      wta: "12:42½",
      wtd: "12:43½",
      eta: "12:57",
      etd: "13:00",
      platform: "1",
      is_passing: 0,
    },
  ];
  const out = collapseRevisits(rows);
  assert.equal(out.length, 1);
  assert.equal(out[0].wta, "12:42½");
  assert.equal(out[0].wtd, "12:43½");
  assert.equal(out[0].wtp, "12:42");
  assert.equal(out[0].etd, "13:00");
  assert.equal(out[0].platform, "1");
});

test("a half-minute copy is the same visit and keeps the precise booked time", () => {
  const rows = [
    { tiploc: "BOWSFLD", seq: 7, wtp: "11:21½", atp: "11:21", is_passing: 1 },
    { tiploc: "BOWSFLD", seq: 52, wtp: "11:21", is_passing: 1 },
    { tiploc: "YORK", seq: 16, crs: "YRK", std: "12:20", wtd: "12:20½", atd: "12:20", is_passing: 0 },
    { tiploc: "YORK", seq: 83, crs: "YRK", std: "12:20", wtd: "12:20", is_passing: 0 },
  ];
  const out = collapseRevisits(rows);
  assert.deepEqual(out.map((row) => row.tiploc), ["BOWSFLD", "YORK"]);
  assert.equal(out[0].wtp, "11:21½");
  assert.equal(out[0].atp, "11:21");
  assert.equal(out[1].wtd, "12:20½");
  assert.equal(out[1].seq, 16);
});

test("passes filed on a second copy of this journey stay in running order", () => {
  const rows = [
    { tiploc: "YORK", seq: 16, crs: "YRK", std: "12:20", wtd: "12:20½", is_passing: 0 },
    { tiploc: "WHRDJN", seq: 24, wtp: "12:46½", is_passing: 1 },
    { tiploc: "MRLY", seq: 25, wtp: "12:50½", is_passing: 1 },
    { tiploc: "MIRFEJN", seq: 28, wtp: "12:59½", is_passing: 1 },
    { tiploc: "HETNLJN", seq: 29, wtp: "13:01", is_passing: 1 },
    { tiploc: "HDRSFLD", seq: 31, crs: "HUD", std: "13:07", wtd: "13:07½", is_passing: 0 },
    { tiploc: "MRSN", seq: 32, wtp: "13:14½", is_passing: 1 },
    { tiploc: "MNCRIAP", seq: 51, crs: "MIA", sta: "14:08", is_passing: 0 },
    { tiploc: "COTNGLY", seq: 60, wtp: "12:48", is_passing: 1 },
    { tiploc: "MIRFILD", seq: 65, wtp: "13:00", is_passing: 1 },
    { tiploc: "SLTHWTE", seq: 67, wtp: "13:11", is_passing: 1 },
    { tiploc: "HDRSFLD", seq: 84, crs: "HUD", std: "13:07", wtd: "13:07", is_passing: 0 },
    { tiploc: "YORK", seq: 83, crs: "YRK", std: "12:20", wtd: "12:20", is_passing: 0 },
  ];
  const out = collapseRevisits(dropCifTailAfterPublicTerminus(rows));
  assert.deepEqual(
    out.map((row) => row.tiploc),
    ["YORK", "WHRDJN", "COTNGLY", "MRLY", "MIRFEJN", "MIRFILD", "HETNLJN", "HDRSFLD", "SLTHWTE", "MRSN", "MNCRIAP"],
  );
  assert.equal(out.filter((row) => row.tiploc === "YORK").length, 1);
  assert.equal(out.filter((row) => row.tiploc === "HDRSFLD").length, 1);
});

test("drops a CIF working glued on after the public terminus", () => {
  const rows = [
    { tiploc: "MNCRIAP", crs: "MIA", seq: 0, std: "16:44", is_passing: 0 },
    { tiploc: "LEEDS", crs: "LDS", seq: 1, sta: "18:13", std: "18:15", is_passing: 0 },
    { tiploc: "SBRN", crs: "SLB", seq: 2, sta: "19:58", is_passing: 0 },
    { tiploc: "THRPSBJ", crs: null, seq: 3, wtp: "17:03", is_passing: 1 },
    { tiploc: "TODMRDN", crs: "TOD", seq: 4, sta: "17:25", std: "17:25", is_passing: 0 },
    { tiploc: "BRHOUSE", crs: "BGH", seq: 5, sta: "17:49", std: "17:49", is_passing: 0 },
  ];
  assert.deepEqual(
    dropCifTailAfterPublicTerminus(rows).map((r) => r.tiploc),
    ["MNCRIAP", "LEEDS", "SBRN"],
  );
});

test("keeps advertised westbound calls after Leeds even without CRS", () => {
  const rows = [
    { tiploc: "SCARBRO", crs: "SCA", seq: 0, std: "17:00", is_passing: 0 },
    { tiploc: "LEEDS", crs: "LDS", seq: 1, sta: "19:40", std: "19:45", is_passing: 0 },
    { tiploc: "BRHOUSE", crs: null, seq: 2, sta: "20:10", std: "20:11", is_passing: 0 },
    { tiploc: "MNCRVIC", crs: null, seq: 3, sta: "21:18", is_passing: 0 },
  ];
  assert.deepEqual(
    dropCifTailAfterPublicTerminus(rows).map((r) => r.tiploc),
    ["SCARBRO", "LEEDS", "BRHOUSE", "MNCRVIC"],
  );
  const { origin, dest } = publicJourneyEnds(rows);
  assert.equal(origin.crs, "SCA");
  assert.equal(dest.tiploc, "MNCRVIC");
});

test("keeps a later public arrival when the train has not arrived", () => {
  const kept = recoverBookedPublic({
    tiploc: "ABRDEEN",
    crs: "ABD",
    sta: "07:50",
    wta: "07:34",
    eta: "07:50",
  });
  assert.equal(kept.sta, "07:50");
});

test("recovers public dep when Darwin copied the actual onto std", () => {
  const recovered = recoverBookedPublic({
    tiploc: "MNCRVIC",
    crs: "MCV",
    sta: "17:08",
    std: "16:59",
    wta: "17:13",
    wtd: "17:15",
    atd: "16:59",
  });
  assert.equal(recovered.std, "17:15");
});

test("an early estimate does not move a booked timing point", () => {
  const rows = [
    { tiploc: "EDINBUR", seq: 0, std: "21:15", wtd: "21:15" },
    { tiploc: "HAYMRKT", seq: 2, wtd: "21:19" },
    { tiploc: "EDINPRK", seq: 16, wtp: "21:21", etp: "09:38" },
    { tiploc: "GLGQHL", seq: 15, sta: "22:04", wta: "22:04" },
  ];
  assert.deepEqual(
    sortCallsByBookedTime(rows).map((r) => r.tiploc),
    ["EDINBUR", "HAYMRKT", "EDINPRK", "GLGQHL"],
  );
});

test("a working dwell with no public time is a pass", () => {
  assert.equal(isWorkingPass({ tiploc: "CHFN", crs: "CHF", wta: "16:56", wtd: "16:57" }), true);
  assert.equal(isWorkingPass({ tiploc: "YORK", crs: "YRK", sta: "17:08", std: "17:11", wta: "17:08", wtd: "17:11" }), false);
  assert.equal(isWorkingPass({ tiploc: "EDINBUR", wta: "00:56", wtd: "01:24", is_passing: 0 }), false);
  assert.equal(isWorkingPass({ tiploc: "EDINBUR", wta: "00:39", is_passing: 0 }), false);
  assert.equal(isWorkingPass({ tiploc: "HAYMRKT", wtp: "00:34½", is_passing: 1 }), true);
  assert.equal(isWorkingPass({ tiploc: "ABHLJN", wta: "17:31", wtd: "17:34", is_passing: 0 }), true);
});

test("working timetable order counts the half minute and ignores a later public time", () => {
  const rows = [
    { tiploc: "PASS", seq: 2, wtp: "10:04½" },
    { tiploc: "STOP", seq: 1, sta: "10:06", std: "10:07", wta: "10:04", wtd: "10:06" },
    { tiploc: "NEXT", seq: 3, wtp: "10:05" },
    { tiploc: "EARLY", seq: 4, wtp: "10:04", atp: "09:50" },
  ];
  assert.deepEqual(
    sortCallsByWttTime(rows).map((row) => row.tiploc),
    ["STOP", "EARLY", "PASS", "NEXT"],
  );
});

test("a live report is placed against live times, not an earlier booked time", () => {
  const rows = [
    { tiploc: "DIGGLEJ", wtp: "14:18", atp: "14:21" },
    { tiploc: "GFLD", wtp: "14:20", atp: "14:23" },
    { tiploc: "UPRMLJN", atp: "14:22" },
    { tiploc: "MOSSLEY", wtp: "14:22", atp: "14:26" },
  ];
  assert.deepEqual(
    sortCallsByWttTime(rows).map((row) => row.tiploc),
    ["DIGGLEJ", "UPRMLJN", "GFLD", "MOSSLEY"],
  );
});

test("a row with no clock stays beside the row it followed, not at the end", () => {
  const rows = [
    { tiploc: "A", wtd: "10:00" },
    { tiploc: "NOCLOCK" },
    { tiploc: "B", wta: "10:10" },
    { tiploc: "C", wta: "10:20" },
  ];
  assert.deepEqual(
    sortCallsByWttTime(rows).map((row) => row.tiploc),
    ["A", "NOCLOCK", "B", "C"],
  );
});

test("a booked pass nobody reported keeps the lateness of the call before it", () => {
  const rows = [
    { tiploc: "START", wtd: "08:00", atd: "08:40" },
    { tiploc: "UNSEEN", wtp: "08:20" },
    { tiploc: "REPORT", atp: "08:55" },
    { tiploc: "END", wta: "09:00", ata: "09:40" },
  ];
  assert.deepEqual(
    sortCallsByWttTime(rows).map((row) => row.tiploc),
    ["START", "REPORT", "UNSEEN", "END"],
  );
});

test("a report a few seconds earlier sits before the call that shares its minute", () => {
  const rows = [
    { tiploc: "DEW", wtd: "12:06", atd: "12:10:00" },
    { tiploc: "THHLNWJ", wtp: "12:08½", atp: "12:12:48" },
    { tiploc: "RTHP", atp: "12:12:31" },
    { tiploc: "MIRFEJN", wtp: "12:10", atp: "12:13:19" },
  ];
  assert.deepEqual(
    sortCallsByWttTime(rows).map((row) => row.tiploc),
    ["DEW", "RTHP", "THHLNWJ", "MIRFEJN"],
  );
});

test("a live report with no working time still sits on the clock", () => {
  const rows = [
    { tiploc: "A", seq: 0, wtd: "10:00" },
    { tiploc: "C", seq: 2, wta: "10:20" },
    { tiploc: "B", seq: 9, atp: "10:10" },
  ];
  assert.deepEqual(
    sortCallsByWttTime(rows).map((row) => row.tiploc),
    ["A", "B", "C"],
  );
});

test("working timetable order keeps a sleeper after midnight", () => {
  const rows = [
    { tiploc: "OXF", seq: 2, wta: "00:45" },
    { tiploc: "PAD", seq: 0, wtd: "23:50" },
    { tiploc: "RDG", seq: 1, wtp: "00:20½" },
  ];
  assert.deepEqual(
    sortCallsByWttTime(rows).map((row) => row.tiploc),
    ["PAD", "RDG", "OXF"],
  );
});

test("a morning portion filed after the evening terminus stays in working time order", () => {
  const rows = [
    { tiploc: "BRSTLTM", seq: 10, std: "12:32", wtd: "12:32" },
    { tiploc: "EDINBUR", seq: 40, sta: "19:11", wta: "19:11" },
    { tiploc: "PLYMTH", seq: 80, std: "10:27", wtd: "10:27" },
    { tiploc: "TAUNTON", seq: 90, sta: "11:53", std: "11:53", wta: "11:51", wtd: "11:53" },
    { tiploc: "BRDGWTR", seq: 5, wtp: "12:01" },
  ];
  assert.deepEqual(
    sortCallsByWttTime(rows).map((row) => row.tiploc),
    ["PLYMTH", "TAUNTON", "BRDGWTR", "BRSTLTM", "EDINBUR"],
  );
  assert.deepEqual(
    sortCallsByJourneyTime(rows).map((row) => row.tiploc),
    ["PLYMTH", "TAUNTON", "BRDGWTR", "BRSTLTM", "EDINBUR"],
  );
  const { origin, dest } = publicJourneyEnds(rows);
  assert.equal(origin.tiploc, "PLYMTH");
  assert.equal(dest.tiploc, "EDINBUR");
});

test("a long daytime gap is not treated as an overnight", () => {
  const rows = [
    { tiploc: "LATE", seq: 2, wtd: "21:00" },
    { tiploc: "MID", seq: 1, wtd: "09:00" },
    { tiploc: "EARLY", seq: 0, wtd: "08:00" },
  ];
  assert.deepEqual(
    sortCallsByWttTime(rows).map((row) => row.tiploc),
    ["EARLY", "MID", "LATE"],
  );
});

test("a reported pass stays in running order when the first call left a minute early", () => {
  const rows = [
    { tiploc: "KNGX", wtd: "16:39", atd: "16:38" },
    { tiploc: "FNPK", wtp: "16:43", atp: "16:43" },
    { tiploc: "WLWYNN", atp: "16:56:56" },
    { tiploc: "DONC", wta: "18:20", wtd: "18:22", ata: "18:21", atd: "18:23" },
    { tiploc: "DONCRMT", atp: "18:28:50" },
    { tiploc: "FZW", wtp: "18:50", atp: "18:51" },
  ];
  assert.deepEqual(
    sortCallsByWttTime(rows).map((row) => row.tiploc),
    ["KNGX", "FNPK", "WLWYNN", "DONC", "DONCRMT", "FZW"],
  );
});
