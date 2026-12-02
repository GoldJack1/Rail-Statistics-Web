/**
 * Which locations in the catalog are junctions. The catalog (CORPUS and TIPLOC) holds every named place a train
 * is timed at: stations, junctions, signals, sidings and depots. A junction is named as one: "Apperley Junction",
 * "Leeds East Junction.", "Dryclough Jn".
 */

/** A name that says junction. */
const JUNCTION_WORD = /\b(?:junction|junctions|jn|jcn|jct)\b/i;
/** A name that says it is something else on the same site: a siding, a depot, a signal. */
const NOT_A_JUNCTION = /\b(?:sidings?|sdgs?|depot|yard|signals?|sig)\b/i;

export function isJunctionName(name) {
  const text = String(name ?? "");
  return JUNCTION_WORD.test(text) && !NOT_A_JUNCTION.test(text);
}

/** SQL for the names that may be junctions, to cut the rows before `isJunctionName` is applied. */
export const JUNCTION_NAME_SQL =
  "(UPPER(name) LIKE '%JUNCTION%' OR UPPER(name) LIKE '% JN%' OR UPPER(name) LIKE '% JCN%' OR UPPER(name) LIKE '% JCT%')";
