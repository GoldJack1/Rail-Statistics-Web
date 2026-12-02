/**
 * The wording for Darwin's reason codes, read from DATA_DIR/reason-codes.json, which fetch-darwin-ref.js writes each
 * morning from the Darwin reference file. The file is read again when it changes.
 *
 *   reasonText("late", "100")          "This train has been delayed by a broken down train"
 *   reasonText("cancellation", "100")  "This train has been cancelled because of a broken down train"
 *
 * Null when the code is not in the list or the file is not there. A two-letter Network Rail delay code, such as JK,
 * is not a Darwin code and has no wording here.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

let loaded = { path: "", stamp: -1, body: null };

function body() {
  const path = join(process.env.DATA_DIR || "./data", "reason-codes.json");
  if (!existsSync(path)) return null;
  const stamp = statSync(path).mtimeMs;
  if (loaded.path === path && loaded.stamp === stamp) return loaded.body;
  let parsed = null;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    parsed = null;
  }
  loaded = { path, stamp, body: parsed };
  return parsed;
}

/** `kind` is "late" or "cancellation". */
export function reasonText(kind, code) {
  const text = body()?.[kind]?.[String(code ?? "").trim()];
  return typeof text === "string" && text ? text : null;
}

/** Which Darwin reference file the wording is from, or null. */
export function reasonCodesSource() {
  const parsed = body();
  return parsed ? { timetableId: parsed.timetableId, version: parsed.version, fetchedAt: parsed.fetchedAt } : null;
}
