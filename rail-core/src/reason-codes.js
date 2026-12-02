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
import delayCodes from "./delay-attribution-codes.json" with { type: "json" };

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

/**
 * Network Rail's two-letter delay attribution code, which TRUST gives a cancellation, as passenger wording:
 * `trustReasonText("JK")` is "Flooding not due to exceptional weather". Null for a code not in the list.
 */
export function trustReasonText(code) {
  return delayCodes.codes[String(code ?? "").trim().toUpperCase()]?.short ?? null;
}

/**
 * A stored delay reason as `{ source, reason, code? }`, or null. What is stored is a Darwin late-running code such as
 * "507", a Network Rail code such as "TG", or already words. A code with no wording keeps the code, and the reason
 * says so instead of showing a bare number.
 */
export function delayReasonObject(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (/^\d{1,4}$/.test(text)) return { source: "darwin", reason: reasonText("late", text) ?? "Reason not known", code: text };
  if (/^[A-Za-z0-9]{2}$/.test(text)) {
    const words = trustReasonText(text);
    if (words) return { source: "ts", reason: words, code: text.toUpperCase() };
  }
  return { source: "ts", reason: text };
}
