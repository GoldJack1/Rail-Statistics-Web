#!/usr/bin/env node
/**
 * Builds src/delay-attribution-codes.json: Network Rail's two-letter delay attribution codes (the codes TRUST gives a
 * cancellation, such as JK or PD) with their description, from the table at railwaycodes.org.uk. Run it again when
 * the list changes.
 *
 *   node scripts/build-delay-codes.mjs
 *
 * A code the table marks as removed is kept with `removed` set, so an old service still reads.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE = "https://railwaycodes.org.uk/operators/delay.shtm";
const here = dirname(fileURLToPath(import.meta.url));

const response = await fetch(SOURCE, { headers: { "User-Agent": "RailStatistics-rail-core/1.0" } });
if (!response.ok) throw new Error(`${SOURCE}: ${response.status}`);
const html = await response.text();

const entities = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'" };
const plain = (fragment) =>
  fragment
    .replace(/<abbr[^>]*>([\s\S]*?)<\/abbr>/gi, "$1")
    .replace(/<em>[\s\S]*?<\/em>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, (e) => entities[e.toLowerCase()] ?? e)
    .replace(/\s+/g, " ")
    .trim();

/** The wording for a passenger: the first clause, without the brackets and notes that follow it. */
function shortWording(description) {
  const cut = description.replace(/\s*\([^)]*\)?/g, "").split(/;/)[0].replace(/[\s,]+$/, "").trim();
  return cut.length >= 8 ? cut : description;
}

const codes = {};
for (const row of html.matchAll(/<tr>\s*<td>([A-Z0-9]{1,2})<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<\/tr>/g)) {
  const [, code, descriptionHtml, abbreviationHtml] = row;
  const description = plain(descriptionHtml);
  if (!description) continue;
  const removed = /<em>\s*removed\s*(\d{4})?\s*<\/em>/i.exec(descriptionHtml);
  codes[code] = {
    short: shortWording(description),
    description,
    abbreviation: plain(abbreviationHtml.split(/<em>/i)[0]),
    ...(removed ? { removed: removed[1] || true } : {}),
  };
}
if (Object.keys(codes).length < 100) throw new Error(`only ${Object.keys(codes).length} codes read: the page has changed`);
const out = join(here, "../src/delay-attribution-codes.json");
writeFileSync(out, `${JSON.stringify({ source: SOURCE, builtAt: new Date().toISOString().slice(0, 10), codes }, null, 1)}\n`);
console.log(`${Object.keys(codes).length} codes -> ${out}`);
