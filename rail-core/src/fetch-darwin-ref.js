#!/usr/bin/env node
/**
 * 03:02 Europe/London pull of Darwin's timetable reference files, from
 *   gs://<bucket>/DarwinTimetableFiles/PPTimetable   (DARWIN_REF_GCS names another folder)
 *
 * The files are named `<timetableId>_ref_v<N>.xml.gz`. The newest timetable's files are copied into TT_DIR, and the
 * reasons in the newest version are written to DATA_DIR/reason-codes.json for reason-codes.js:
 *   late-running reasons and cancellation reasons, each a code and its wording.
 *
 * The file for a day can land a little after 03:02, so the job waits for today's, checking every minute for up to
 * DARWIN_REF_WAIT_MIN minutes (30). If today's has not come it takes the newest there is and says so.
 *
 *   node src/fetch-darwin-ref.js [--no-wait] [--dir <folder to copy into>]
 */
import "./load-env.js";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { londonCalendarYmd } from "./calendar-day.js";

const BUCKET = (process.env.TT_GCS_BUCKET || "gs://rail-statistics.firebasestorage.app").replace(/\/$/, "");
const FOLDER = (process.env.DARWIN_REF_GCS || `${BUCKET}/DarwinTimetableFiles/PPTimetable`).replace(/\/$/, "");
const WAIT_MIN = Number(process.env.DARWIN_REF_WAIT_MIN ?? 30);
const gsutil = process.env.GSUTIL_PATH || "gsutil";

/** `20261202020534_ref_v4.xml.gz` -> `{ id: "20261202020534", version: 4 }`. */
export function parseRefName(name) {
  const match = /(?:^|\/)(\d{14})_ref_v(\d+)\.xml\.gz$/.exec(String(name || ""));
  return match ? { id: match[1], version: Number(match[2]), name: String(name) } : null;
}

/** The newest timetable's reference files, highest version last. Null when there are none. */
export function newestRefFiles(names) {
  const files = names.map(parseRefName).filter(Boolean);
  if (!files.length) return null;
  const id = files.reduce((best, file) => (file.id > best ? file.id : best), "");
  return { id, files: files.filter((file) => file.id === id).sort((a, b) => a.version - b.version) };
}

const unescapeXml = (text) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");

function reasonsIn(xml, tag) {
  const block = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
  const out = {};
  if (!block) return out;
  for (const row of block[1].matchAll(/<Reason\s+code="([^"]*)"\s+reasontext="([^"]*)"\s*\/>/g)) out[row[1]] = unescapeXml(row[2]);
  return out;
}

/** The late-running and cancellation reasons in a reference file's XML. */
export function readReasons(xml) {
  return { late: reasonsIn(xml, "LateRunningReasons"), cancellation: reasonsIn(xml, "CancellationReasons") };
}

/** Writes the file whole or not at all, and keeps the one it replaces as .bak. */
function writeAtomic(path, body) {
  if (existsSync(path)) copyFileSync(path, `${path}.bak`);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, body);
  renameSync(tmp, path);
}

function listFolder() {
  const result = spawnSync(gsutil, ["ls", `${FOLDER}/`], { encoding: "utf8", env: process.env });
  if (result.status !== 0) throw new Error(`gsutil ls ${FOLDER}: ${String(result.stderr || "").trim().split("\n").pop()}`);
  return result.stdout.split("\n").map((line) => line.trim()).filter(Boolean);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const argv = process.argv.slice(2);
  const wait = !argv.includes("--no-wait");
  const dirAt = argv.indexOf("--dir");
  const ttDir = dirAt >= 0 ? argv[dirAt + 1] : process.env.TT_DIR ?? "./tt";
  const dataDir = process.env.DATA_DIR || "./data";
  mkdirSync(ttDir, { recursive: true });
  mkdirSync(dataDir, { recursive: true });

  const cred = process.env.GOOGLE_APPLICATION_CREDENTIALS || "/home/darwin/.config/gcloud/tt-fetch-sa.json";
  if (existsSync(cred)) {
    process.env.GOOGLE_APPLICATION_CREDENTIALS = cred;
    spawnSync("gcloud", ["auth", "activate-service-account", `--key-file=${cred}`, "--quiet"], { stdio: "ignore", env: process.env });
  }
  process.env.CLOUDSDK_CORE_PROJECT = process.env.CLOUDSDK_CORE_PROJECT || "rail-statistics";

  const today = londonCalendarYmd().replaceAll("-", "");
  const deadline = Date.now() + (wait ? WAIT_MIN : 0) * 60_000;
  let newest = null;
  for (;;) {
    newest = newestRefFiles(listFolder());
    if (newest && newest.id.slice(0, 8) >= today) break;
    if (Date.now() >= deadline) break;
    console.log(`darwin ref: newest is ${newest ? newest.id : "none"}, waiting for ${today}`);
    await sleep(60_000);
  }
  if (!newest) throw new Error(`no reference files in ${FOLDER}`);
  if (newest.id.slice(0, 8) < today) console.warn(`darwin ref: today's file has not come, using ${newest.id}`);

  for (const file of newest.files) {
    const target = join(ttDir, file.name.split("/").pop());
    if (existsSync(target)) continue;
    const result = spawnSync(gsutil, ["cp", "-n", file.name, ttDir], { stdio: "inherit", env: process.env });
    if (result.status !== 0) throw new Error(`gsutil cp ${file.name} failed`);
  }

  // The newest version that reads and holds the reasons.
  for (const file of [...newest.files].reverse()) {
    const reasons = readReasons(gunzipSync(readFileSync(join(ttDir, file.name.split("/").pop()))).toString("utf8"));
    const late = Object.keys(reasons.late).length;
    const cancellation = Object.keys(reasons.cancellation).length;
    if (late < 50 || cancellation < 50) continue;
    const out = join(dataDir, "reason-codes.json");
    writeAtomic(out, `${JSON.stringify({ timetableId: newest.id, version: file.version, fetchedAt: new Date().toISOString(), ...reasons })}\n`);
    console.log(`darwin ref: ${newest.id} v${file.version}, ${late} late-running and ${cancellation} cancellation reasons -> ${out}`);
    return;
  }
  throw new Error(`darwin ref: no version of ${newest.id} holds the reasons, nothing written`);
}

// Only when run as a script, so the readers can be tested.
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
