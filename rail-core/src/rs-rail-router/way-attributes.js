/**
 * What an OpenStreetMap railway way means for routing: its kind, speed, power and gauge, read once
 * when the graph is built and stored as small numbers. Nothing here depends on any other router.
 */

/** Railway kinds the graph keeps, as the small number stored on each edge. */
export const KIND = { rail: 1, light_rail: 2, subway: 3, tram: 4, narrow_gauge: 5, funicular: 6, monorail: 7 };
export const KIND_NAMES = Object.fromEntries(Object.entries(KIND).map(([name, code]) => [code, name]));
export const RAILWAY_VALUES = Object.keys(KIND);

/** Bits of an edge's flags. */
export const FLAG = {
  /** A siding, yard or spur: a train does not run through it on a journey. */
  SERVICE: 1,
  /** Freight only, or closed to passengers. */
  FREIGHT: 2,
  /** A high-speed line (OSM highspeed=yes, or signed for 250 km/h or more). */
  HIGHSPEED: 4,
  TUNNEL: 8,
  BRIDGE: 16,
  /** A heritage line. */
  PRESERVED: 32,
  /** A crossover between running lines. It is a normal way across, not a siding. */
  CROSSOVER: 64,
};

export const USAGE = { unknown: 0, main: 1, branch: 2, industrial: 3, military: 4, tourism: 5, test: 6 };

/** How an edge's `electrified` tag is stored. 0 is "not tagged". */
export const ELECTRIFIED = { unknown: 0, no: 1, contact_line: 2, rail: 3, yes: 4, ground_level: 5, other: 6 };
export const ELECTRIFIED_NAMES = {
  0: "unknown",
  1: "no",
  2: "contact_line",
  3: "rail",
  4: "yes",
  5: "ground-level_power_supply",
  6: "other",
};

const MPH_TO_KPH = 1.609344;
const HIGHSPEED_KPH = 250;

/**
 * A speed in km/h from an OSM maxspeed value: "100", "45 mph", "125 km/h", "50;70". A list takes its
 * first speed. Words such as "signals" or "none" give 0, which means "not stated".
 */
export function parseSpeedKph(value) {
  const match = /^\s*(\d+(?:\.\d+)?)\s*(mph|km\/h|kmh|kph)?/i.exec(String(value ?? ""));
  if (!match) return 0;
  const n = Number(match[1]);
  if (!(n > 0)) return 0;
  return Math.round(/mph/i.test(match[2] ?? "") ? n * MPH_TO_KPH : n);
}

/** The first number of an OSM value such as "25000" or "1435;1000", or 0. */
export function firstNumber(value) {
  const match = /^\s*(\d+(?:\.\d+)?)/.exec(String(value ?? ""));
  return match ? Number(match[1]) : 0;
}

function electrifiedCode(tags) {
  const raw = String(tags.electrified ?? tags["railway:electrified"] ?? "").toLowerCase();
  if (!raw) return ELECTRIFIED.unknown;
  // A list ("contact_line;rail") is electrified. Its first entry names the system.
  const first = raw.split(";")[0].trim();
  if (first === "no" || first === "none") return ELECTRIFIED.no;
  if (first === "contact_line" || first === "overhead") return ELECTRIFIED.contact_line;
  if (first === "rail" || first === "4th_rail" || first === "third_rail") return ELECTRIFIED.rail;
  if (first === "yes") return ELECTRIFIED.yes;
  if (first === "ground-level_power_supply") return ELECTRIFIED.ground_level;
  return ELECTRIFIED.other;
}

function usageCode(tags) {
  return USAGE[String(tags.usage ?? "").toLowerCase()] ?? USAGE.unknown;
}

/** A way's tags as the numbers stored on its edges. A way that is not usable railway gives null. */
export function classifyWay(tags) {
  const kind = KIND[tags.railway];
  if (!kind) return null;
  // A way closed for good is not a route. These are rarely tagged railway=rail, but they are.
  if (tags.disused === "yes" || tags.abandoned === "yes" || tags.construction === "yes") return null;

  const service = String(tags.service ?? "").toLowerCase();
  const usage = usageCode(tags);
  const speed = parseSpeedKph(tags.maxspeed);
  let flags = 0;
  if (service === "crossover") flags |= FLAG.CROSSOVER;
  else if (service === "siding" || service === "yard" || service === "spur") flags |= FLAG.SERVICE;
  if (
    tags["railway:traffic_mode"] === "freight" ||
    tags.passenger === "no" ||
    usage === USAGE.industrial ||
    usage === USAGE.military
  ) {
    flags |= FLAG.FREIGHT;
  }
  if (tags.highspeed === "yes" || speed >= HIGHSPEED_KPH) flags |= FLAG.HIGHSPEED;
  if (tags.tunnel && tags.tunnel !== "no") flags |= FLAG.TUNNEL;
  if (tags.bridge && tags.bridge !== "no") flags |= FLAG.BRIDGE;
  if (tags["railway:preserved"] === "yes" || usage === USAGE.tourism) flags |= FLAG.PRESERVED;

  return {
    kind,
    speed,
    flags,
    usage,
    elec: electrifiedCode(tags),
    // Voltage in volts, frequency in tenths of a hertz, gauge in millimetres. 0 is "not tagged".
    volt: Math.round(firstNumber(tags.voltage)),
    freq: Math.round(firstNumber(tags.frequency) * 10),
    gauge: Math.round(firstNumber(tags.gauge)),
  };
}
