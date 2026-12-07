/**
 * Network Rail numeric TOC id (TRUST toc_id) → ATOC two-letter code.
 * Taken from TRUST activations matched by train UID to the atoc_code in Network Rail's
 * schedule file (4–7 December 2026). Numbers shared by several operators are left out
 * (06; 88 covers Southern, Thameslink, Great Northern and Gatwick Express), so the
 * timetable's own operator code is used for those.
 */
export const TRUST_TOC_ID = {
  5: "ZZ", 7: "ZZ", 8: "ZZ", 9: "ZZ", // freight companies
  11: "SO",
  12: "LF",
  19: "SJ",
  20: "TP",
  21: "LE",
  22: "GC",
  23: "NT",
  25: "GW",
  27: "XC",
  28: "EM",
  29: "LM",
  30: "LO",
  33: "XR",
  34: "ZZ",
  35: "CS",
  36: "TY",
  39: "ZZ",
  40: "ZZ",
  41: "PX",
  42: "ZZ",
  45: "LD",
  46: "ZZ",
  49: "ZZ",
  50: "WR",
  51: "NY",
  54: "ZZ",
  55: "HT",
  56: "TW",
  60: "SR",
  61: "GR",
  64: "ME",
  65: "VT",
  66: "ZZ",
  71: "AW",
  72: "ZZ",
  74: "CH",
  79: "CC",
  80: "SE",
  84: "SW",
  85: "IL",
  86: "HX",
  89: "LS",
  91: "LT",
  93: "LT",
  97: "ZZ",
};

export function tocFromTrustId(value) {
  if (value == null || value === "") return null;
  const s = String(value).trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(s)) return s;
  const n = Number(s);
  if (Number.isFinite(n) && TRUST_TOC_ID[n]) return TRUST_TOC_ID[n];
  return null;
}

export function headcodeFromTrustTrainId(trainId) {
  const s = String(trainId || "");
  const slice = s.slice(2, 6);
  if (/^[0-9][A-Z][0-9]{2}$/i.test(slice)) return slice.toUpperCase();
  if (/^[0-9][A-Z][0-9]{2}$/i.test(s)) return s.toUpperCase();
  return null;
}
