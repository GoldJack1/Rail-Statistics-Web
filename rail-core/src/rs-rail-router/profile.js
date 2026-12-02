/**
 * What a request may use and what each edge costs: the profile (train, tram, metro, all), the track
 * filters, and the time and weight per metre of every edge.
 *
 * Weight is what the search minimises. It is time, made larger for track a passenger train does not
 * normally use. Time is what the journey would take, and is what a route reports.
 */
import { ELECTRIFIED, FLAG, KIND, USAGE } from "./way-attributes.js";

export const PROFILE_NAMES = ["train", "tram", "metro", "all"];

const PROFILE_KINDS = {
  train: new Set([KIND.rail]),
  tram: new Set([KIND.tram]),
  metro: new Set([KIND.subway, KIND.light_rail]),
  all: new Set(Object.values(KIND)),
};

/** Speed in km/h where OpenStreetMap states none. */
const DEFAULT_KPH = {
  [KIND.rail]: 80,
  [KIND.light_rail]: 60,
  [KIND.subway]: 50,
  [KIND.tram]: 40,
  [KIND.narrow_gauge]: 40,
  [KIND.funicular]: 15,
  [KIND.monorail]: 40,
};
const MAIN_LINE_KPH = 120;
const BRANCH_KPH = 90;
const SERVICE_KPH = 25;
const CROSSOVER_KPH = 40;
const PRESERVED_KPH = 40;

/** How much more a metre of each kind of track weighs. A route avoids these unless it has to use them. */
const SERVICE_WEIGHT = 6;
const FREIGHT_WEIGHT = 4;
const PRESERVED_WEIGHT = 3;
const TEST_WEIGHT = 5;

/**
 * Trains run on the left. A metre of track that is the right-hand one of a pair weighs this much more, so a route
 * crosses to the left-hand track when a crossover lets it, rather than staying on the wrong side. It is the extra
 * on top of the normal weight, and applies to the part of an edge that is on the wrong side (see sides.js).
 */
export const WRONG_SIDE_EXTRA = 2;

/** Voltage range in volts, and frequency range in tenths of a hertz, of each power system. */
export const POWER_SYSTEMS = {
  "25kv": { volts: [24000, 26000], tenthsHz: [475, 525] },
  "15kv": { volts: [14000, 16000], tenthsHz: [150, 175] },
  "3kv": { volts: [2900, 3100], tenthsHz: [0, 0] },
  "1.5kv": { volts: [1400, 1600], tenthsHz: [0, 0] },
  "750v": { volts: [700, 800], tenthsHz: [0, 0] },
};
export const GAUGES = [1676, 1668, 1600, 1524, 1520, 1435];
/** A gauge choice takes any track within this many mm of it, so 1520 and 1524 run together. */
export const GAUGE_TOLERANCE_MM = 5;
/** Narrow gauge is any track of 1067 mm or less. */
export const NARROW_GAUGE_MAX_MM = 1067;

export const DEFAULT_FILTERS = Object.freeze({ avoidHighspeed: false, maxSpeed: 0, electrifiedOnly: false, power: [], gauge: "" });

/** Filters from a request body, with anything unrecognised left out. */
export function readFilters(input) {
  const f = input && typeof input === "object" ? input : {};
  const maxSpeed = Math.round(Number(f.maxSpeed));
  const gauge = String(f.gauge ?? "");
  const power = (Array.isArray(f.power) ? f.power : []).map(String).filter((key) => key in POWER_SYSTEMS);
  return {
    avoidHighspeed: f.avoidHighspeed === true,
    maxSpeed: Number.isFinite(maxSpeed) && maxSpeed >= 10 && maxSpeed <= 400 ? maxSpeed : 0,
    electrifiedOnly: f.electrifiedOnly === true,
    power: [...new Set(power)],
    gauge: gauge === "narrow" || GAUGES.includes(Number(gauge)) ? gauge : "",
  };
}

/** The speed of an edge in km/h: as tagged, else a default for the sort of track it is. */
export function edgeSpeedKph(graph, edge) {
  const tagged = graph.speed[edge];
  if (tagged > 0) return tagged;
  const flags = graph.flags[edge];
  if (flags & FLAG.SERVICE) return SERVICE_KPH;
  if (flags & FLAG.CROSSOVER) return CROSSOVER_KPH;
  if (flags & FLAG.PRESERVED) return PRESERVED_KPH;
  const kind = graph.kind[edge];
  if (kind === KIND.rail) {
    if (graph.usage[edge] === USAGE.main) return MAIN_LINE_KPH;
    if (graph.usage[edge] === USAGE.branch) return BRANCH_KPH;
  }
  return DEFAULT_KPH[kind] ?? 40;
}

function powerAllows(graph, edge, systems) {
  // Track with no voltage tagged passes, as track with no tag always does.
  const volts = graph.volt[edge];
  if (volts === 0) return true;
  const tenths = graph.freq[edge];
  return systems.some(
    (system) =>
      volts >= system.volts[0] &&
      volts <= system.volts[1] &&
      (tenths === 0 || (tenths >= system.tenthsHz[0] && tenths <= system.tenthsHz[1])),
  );
}

function gaugeAllows(graph, edge, gauge) {
  const mm = graph.gauge[edge];
  if (mm === 0) return true;
  if (gauge === "narrow") return mm <= NARROW_GAUGE_MAX_MM;
  return Math.abs(mm - Number(gauge)) <= GAUGE_TOLERANCE_MM;
}

/**
 * The per-edge numbers for a profile and filters:
 * - `allowed`: 1 where the edge may be used.
 * - `weightPerM`: seconds per metre of weight, for each *directed* edge (`2 * edge` forward, `2 * edge + 1` back),
 *   because running the right-hand track of a pair weighs more than running the left-hand one.
 * - `timePerM`: seconds per metre of running time, for each edge.
 * - `minWeightPerM`: the smallest weight of any allowed edge, for the search's estimate of what is left.
 * - `narrowing`: true when a filter closes some track.
 */
export function buildEdgeCosts(graph, profile, rawFilters = DEFAULT_FILTERS) {
  const filters = readFilters(rawFilters);
  // Filters only apply to heavy rail, as they do on the router this one is modelled on.
  const filtering = profile === "train";
  const kinds = PROFILE_KINDS[profile] ?? PROFILE_KINDS.train;
  const systems = filtering ? filters.power.map((key) => POWER_SYSTEMS[key]) : [];
  // A filter that closes track makes a stop near closed track find nothing nearby, rather than a far-off line.
  const narrowing = filtering && (filters.avoidHighspeed || filters.electrifiedOnly || systems.length > 0 || filters.gauge !== "");
  const n = graph.edgeCount;
  const allowed = new Uint8Array(n);
  const weightPerM = new Float32Array(n * 2);
  const timePerM = new Float32Array(n);
  let minWeightPerM = Infinity;

  for (let e = 0; e < n; e++) {
    if (!kinds.has(graph.kind[e])) continue;
    const flags = graph.flags[e];
    if (filtering) {
      if (filters.avoidHighspeed && flags & FLAG.HIGHSPEED) continue;
      if ((filters.electrifiedOnly || systems.length) && graph.elec[e] === ELECTRIFIED.no) continue;
      if (systems.length && !powerAllows(graph, e, systems)) continue;
      if (filters.gauge && !gaugeAllows(graph, e, filters.gauge)) continue;
    }
    let kph = edgeSpeedKph(graph, e);
    if (filtering && filters.maxSpeed > 0) kph = Math.min(kph, filters.maxSpeed);
    const time = 3.6 / kph;
    let multiplier = 1;
    if (flags & FLAG.SERVICE) multiplier = Math.max(multiplier, SERVICE_WEIGHT);
    if (flags & FLAG.FREIGHT) multiplier = Math.max(multiplier, FREIGHT_WEIGHT);
    if (flags & FLAG.PRESERVED) multiplier = Math.max(multiplier, PRESERVED_WEIGHT);
    if (graph.usage[e] === USAGE.test) multiplier = Math.max(multiplier, TEST_WEIGHT);
    allowed[e] = 1;
    timePerM[e] = time;
    const weight = time * multiplier;
    weightPerM[e * 2] = weight * (1 + (WRONG_SIDE_EXTRA * graph.sideFwd[e]) / 255);
    weightPerM[e * 2 + 1] = weight * (1 + (WRONG_SIDE_EXTRA * graph.sideBwd[e]) / 255);
    if (weight < minWeightPerM) minWeightPerM = weight;
  }
  return { allowed, weightPerM, timePerM, narrowing, minWeightPerM: Number.isFinite(minWeightPerM) ? minWeightPerM : 0 };
}

/** Costs kept for the profiles and filters asked for lately, so a repeat request does not rebuild them. */
const costCache = new Map();
const COST_CACHE_SIZE = 8;

export function edgeCostsFor(graph, profile, filters) {
  const f = readFilters(filters);
  const key = `${profile}|${profile === "train" ? JSON.stringify(f) : ""}`;
  let costs = costCache.get(key);
  if (costs && costs.graph === graph) {
    costCache.delete(key);
    costCache.set(key, costs);
    return costs.value;
  }
  costs = { graph, value: buildEdgeCosts(graph, profile, f) };
  costCache.set(key, costs);
  if (costCache.size > COST_CACHE_SIZE) costCache.delete(costCache.keys().next().value);
  return costs.value;
}
