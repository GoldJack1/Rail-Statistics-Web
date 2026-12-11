/**
 * Where every train is now, for the apps' radar map.
 *
 * The feeds carry no GPS. A train is placed between the timing points either side of the
 * clock, using what was reported, then what is forecast, then the booked time plus any
 * known delay. The answer holds the next couple of minutes of points, so a client can
 * keep the dot moving between requests.
 */
import { addCalendarDays, londonInstant } from "./calendar-day.js";
import { sortCallsByWttTime } from "./journey-order.js";

/** How far ahead the points run. */
const AHEAD_MS = 150_000;
/** Booked spans are re-read this often. */
const SPAN_TTL_MS = 5 * 60_000;
/** A train can run this late and still be looked for. */
const LATE_MS = 3 * 60 * 60_000;
const EARLY_MS = 10 * 60_000;

const CALL_COLUMNS = `tiploc, seq, cancelled, sta, std, wta, wtd, wtp, ata, atd, atp, eta, etd, etp, delay_minutes, is_passing`;

const hourStarts = new Map();
/**
 * `londonInstant` builds a date formatter each time, far too slow for every timing point
 * of every train, so it is asked once for each clock hour of a day.
 */
function instant(ymd, day, hour) {
  const key = `${ymd}|${day}|${hour}`;
  let at = hourStarts.get(key);
  if (at === undefined) {
    at = londonInstant(addCalendarDays(ymd, day), `${String(hour).padStart(2, "0")}:00`)?.getTime() ?? null;
    if (hourStarts.size > 500) hourStarts.clear();
    hourStarts.set(key, at);
  }
  return at;
}

/**
 * Turns "HH:MM" clocks, read in journey order, into instants. A large step back means
 * the journey has passed midnight.
 */
function clockReader(ymd) {
  let day = 0;
  let previous = null;
  return (clock) => {
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(clock || ""));
    if (!m) return null;
    const past = (Number(m[2]) * 60 + Number(m[3] || 0)) * 1000;
    let at = instant(ymd, day, Number(m[1]));
    if (at == null) return null;
    at += past;
    if (previous != null && previous - at > 12 * 60 * 60_000) {
      day += 1;
      at = instant(ymd, day, Number(m[1])) + past;
    }
    previous = at;
    return at;
  };
}

const minutes = (clock) => {
  const m = String(clock || "").match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Minutes behind the booked time at this call, from what was reported or is forecast. */
function lateness(c) {
  const pairs = [
    [c.atd || c.etd, c.std || c.wtd],
    [c.ata || c.eta, c.sta || c.wta],
    [c.atp || c.etp, c.wtp],
  ];
  for (const [live, booked] of pairs) {
    const a = minutes(live);
    const b = minutes(booked);
    // Either side of midnight is a few minutes apart, not a day.
    if (a != null && b != null) return ((a - b + 2160) % 1440) - 720;
  }
  return c.delay_minutes == null ? null : Number(c.delay_minutes);
}

/** Replacement buses and ferries are in the timetable beside the trains, but are not trains. */
export function isTrain(service) {
  const category = String(service.category || "").toUpperCase();
  if (category === "BR" || category === "BS" || category === "SS") return false;
  return !/^0[BS]00$/.test(String(service.headcode || service.train_id || ""));
}

/** The lowest `maximumSpeedMph` of the vehicles in a stored formation, or null when none is given. */
export function topSpeed(json) {
  let lowest = null;
  for (const [, mph] of String(json || "").matchAll(/"maximumSpeedMph":\s*"?(\d+(?:\.\d+)?)/g)) {
    const value = Number(mph);
    if (value > 0 && (lowest == null || value < lowest)) lowest = value;
  }
  return lowest;
}

/** The train's journey as `{ tiploc, arrive, depart, reported }`, in time order. */
export function radarTimeline(calls, ymd) {
  const read = clockReader(ymd);
  const out = [];
  let floor = -Infinity;
  // The last known delay carries on to calls with nothing reported or forecast.
  let running = 0;
  for (const c of calls) {
    if (c.cancelled) continue;
    const behind = lateness(c);
    if (behind != null) running = behind;
    const late = running * 60_000;
    // A booked clock, moved by the delay. The reader sees the booked one, so rollover stays true.
    const booked = (clock) => {
      const at = read(clock);
      return at == null ? null : at + late;
    };
    const live = (clock) => (clock ? read(clock) : null);
    // A reported time to the minute happened some time in that minute, so its middle is the best guess.
    const seen = (clock) => {
      const at = live(clock);
      return at == null || /^\d{1,2}:\d{2}:\d{2}/.test(String(clock)) ? at : at + 30_000;
    };
    let arrive = seen(c.ata) ?? live(c.eta) ?? booked(c.wta || c.sta);
    let depart = seen(c.atd) ?? seen(c.atp) ?? live(c.etd) ?? live(c.etp) ?? booked(c.wtd || c.wtp || c.std);
    if (arrive == null) arrive = depart;
    if (depart == null) depart = arrive;
    if (arrive == null) continue;
    // Feeds disagree now and then; time never runs backwards along the journey.
    arrive = Math.max(arrive, floor);
    depart = Math.max(depart, arrive);
    floor = depart;
    out.push({
      tiploc: String(c.tiploc || "").toUpperCase(),
      arrive,
      depart,
      reported: Boolean(c.ata || c.atd || c.atp),
      // In at a station and not yet reported out of it.
      waiting: Boolean(c.ata && !c.atd && !c.atp) && !Number(c.is_passing),
      departed: Boolean(c.atd || c.atp),
      delay: behind,
      stop: !Number(c.is_passing),
    });
  }
  return out;
}

/** How far ahead of the clock a waiting train is held: longer than an answer is reused and the apps then wait. */
const HOLD_MS = 60_000;
/** After this long without a departure report, it was most likely missed. */
const HOLD_LIMIT_MS = 15 * 60_000;

/**
 * Keeps a train at the station it was last reported arriving at until it is reported leaving,
 * whatever it was forecast to do. The later times move on with it.
 */
export function hold(timeline, now) {
  const index = timeline.findLastIndex((t) => t.reported);
  const call = timeline[index];
  // The first call has not been left, so holding there would only take the train off the map.
  if (index < 1 || !call.waiting || now - call.arrive > HOLD_LIMIT_MS) return;
  const shift = now + HOLD_MS - call.depart;
  if (shift <= 0) return;
  call.depart += shift;
  for (let i = index + 1; i < timeline.length; i++) {
    timeline[i].arrive += shift;
    timeline[i].depart += shift;
  }
}

/**
 * Where trains were last held at a station: rid -> { tiploc, shown }. A departure is reported some
 * seconds after the train leaves, and drawing it from its true time snaps it ahead along the line.
 * A train that was being held is instead set off from the moment its departure is first seen.
 */
const held = new Map();

export function release(timeline, now, rid, memory = held) {
  const index = timeline.findLastIndex((t) => t.reported);
  const call = timeline[index];
  if (!call) return memory.delete(rid);
  const state = memory.get(rid);
  if (call.waiting) {
    if (index >= 1) memory.set(rid, { tiploc: call.tiploc, shown: null });
    return;
  }
  if (!state || state.tiploc !== call.tiploc) {
    memory.delete(rid);
    return;
  }
  if (!call.departed) return;
  state.shown ??= now;
  const shift = state.shown - call.depart;
  if (shift <= 0) return;
  // The run to the next call takes as long as it was booked to.
  call.depart += shift;
  for (let i = index + 1; i < timeline.length; i++) {
    timeline[i].arrive += shift;
    timeline[i].depart += shift;
  }
}

/**
 * `[[epochSeconds, lat, lng, stops (1 or 0)], …]` from the point last left to a couple of minutes ahead,
 * or null when the train is not between its first departure and last arrival.
 * `place(tiploc)` gives `[lat, lng]` or null.
 */
export function radarPoints(timeline, now, place) {
  const placed = timeline.map((t) => ({ ...t, at: place(t.tiploc) })).filter((t) => t.at);
  if (placed.length < 2) return null;
  if (now < placed[0].depart || now >= placed[placed.length - 1].arrive) return null;
  let from = 0;
  for (let i = 0; i < placed.length && placed[i].arrive <= now; i++) from = i;
  const points = [];
  const add = (ms, at, halts) => {
    const t = Math.round(ms / 1000);
    const last = points[points.length - 1];
    if (last && last[0] === t) return;
    points.push([t, at[0], at[1], halts]);
  };
  for (let i = from; i < placed.length; i++) {
    const stop = placed[i];
    const halts = stop.stop === false ? 0 : 1;
    add(stop.arrive, stop.at, halts);
    add(stop.depart, stop.at, halts);
    if (stop.depart > now + AHEAD_MS) break;
  }
  return points.length ? points : null;
}

/**
 * Retimes the timeline from `index` so that point is reached at `eta`, the later ones keeping their
 * running times. A stop is not left before it was due to be.
 */
export function retime(timeline, index, eta) {
  const target = timeline[index];
  // Already reported there, which beats an estimate of when it will be.
  if (target.reported) return;
  const left = target.depart;
  const before = timeline[index - 1];
  if (before && before.depart >= eta) before.depart = Math.max(before.arrive, eta - 30_000);
  target.arrive = Math.max(eta, before?.depart ?? eta);
  target.depart = target.stop === false ? target.arrive : Math.max(left, target.arrive);
  const shift = target.depart - left;
  for (let i = index + 1; i < timeline.length; i++) {
    timeline[i].arrive += shift;
    timeline[i].depart += shift;
  }
}

/**
 * Where a journey starts and ends on the clock face, from its clocks in any order: it
 * runs from after the longest quiet gap round to before it, so midnight is no problem.
 */
export function clockSpan(values) {
  const at = [...values].sort((a, b) => a - b);
  let first = 0;
  let gap = at[0] + 1440 - at[at.length - 1];
  for (let i = 1; i < at.length; i++) {
    if (at[i] - at[i - 1] > gap) {
      gap = at[i] - at[i - 1];
      first = i;
    }
  }
  const start = at[first];
  const end = at[(first + at.length - 1) % at.length];
  return [start, end < start ? end + 1440 : end];
}

/** Most journeys are stored in order already, and sorting is the dearest step. */
export function inOrder(calls) {
  let previous = null;
  for (const c of calls) {
    const at = minutes(c.wtd || c.wtp || c.std || c.wta || c.sta);
    // A step of half a day or more is midnight, not a call out of place.
    if (at == null) return false;
    if (previous != null && at < previous && previous - at < 720) return false;
    previous = at;
  }
  return true;
}

/** Trains seen to have arrived, so they are not read again. */
const finished = new Map();
const spanCache = new Map();

/** Each train's booked first and last time on a day, so only running ones are read in full. */
function daySpans(db, ymd, now) {
  const hit = spanCache.get(ymd);
  if (hit && now - hit.at < SPAN_TTL_MS) return hit.spans;
  const clocks = new Map();
  const rows = db.prepare(`SELECT rid, COALESCE(wtd, wtp, std, wta, sta) AS clock FROM calls`);
  for (const row of rows.iterate()) {
    const at = minutes(row.clock);
    if (at == null) continue;
    const list = clocks.get(row.rid);
    if (list) list.push(at);
    else clocks.set(row.rid, [at]);
  }
  const midnight = instant(ymd, 0, 0);
  const spans = new Map();
  for (const [rid, list] of clocks) {
    const [start, end] = clockSpan(list);
    spans.set(rid, { start: midnight + start * 60_000, end: midnight + end * 60_000 });
  }
  spanCache.set(ymd, { at: now, spans });
  return spans;
}

/**
 * Every train running now. `openDay(ymd)` gives a day's database or null, and
 * yesterday is read too for the trains still out after midnight.
 */
export function buildRadar({ openDay, catalog, ymd, now = Date.now(), name = (v) => v, operatorName = () => null, berths = null, vehicleTops = null }) {
  const trains = [];
  const booked = [];
  const seen = new Set();
  const coords = new Map();
  let coordStmt = null;
  try {
    coordStmt = catalog.prepare(`SELECT lat, lon FROM tiploc_geo WHERE tiploc = ?`);
  } catch {
    return { updated: Math.round(now / 1000), trains };
  }
  const place = (tiploc) => {
    if (!coords.has(tiploc)) {
      const row = coordStmt.get(tiploc);
      coords.set(tiploc, row?.lat == null || row?.lon == null ? null : [Number(row.lat.toFixed(5)), Number(row.lon.toFixed(5))]);
    }
    return coords.get(tiploc);
  };
  // Yesterday's trains are all in by late morning, and reading its day costs as much again.
  const earlyHours = now < (instant(ymd, 0, 11) ?? 0);
  for (const day of earlyHours ? [ymd, addCalendarDays(ymd, -1)] : [ymd]) {
    const db = openDay(day);
    if (!db) continue;
    const callStmt = db.prepare(`SELECT ${CALL_COLUMNS} FROM calls WHERE rid = ? ORDER BY seq`);
    const serviceStmt = db.prepare(
      `SELECT uid, headcode, train_id, category, toc, operator_name, origin_crs, destination_crs, origin_name, destination_name, service_type, cancelled FROM services WHERE rid = ?`,
    );
    if (!finished.has(day)) finished.set(day, new Set());
    const done = finished.get(day);
    for (const [rid, span] of daySpans(db, day, now)) {
      if (done.has(rid)) continue;
      if (seen.has(rid) || now < span.start - EARLY_MS || now > span.end + LATE_MS) continue;
      const service = serviceStmt.get(rid);
      if (!service || service.cancelled || !isTrain(service)) continue;
      const calls = callStmt.all(rid);
      const timeline = radarTimeline(inOrder(calls) ? calls : sortCallsByWttTime(calls), day);
      // The signalling has this train to the second: use how long it usually takes from the berth it is in.
      const signal = berths?.predict(db, service.headcode, timeline, now);
      release(timeline, now, rid);
      if (signal) retime(timeline, signal.index, signal.eta);
      hold(timeline, now);
      const points = radarPoints(timeline, now, place);
      if (!points) {
        held.delete(rid);
        const arrived = timeline[timeline.length - 1]?.arrive;
        if (arrived != null && arrived < now - EARLY_MS) done.add(rid);
        continue;
      }
      const reported = timeline.filter((t) => t.reported);
      // Freight booked to be well on its way and never once reported most likely did not run.
      if (service.service_type !== "passenger" && !reported.length && now - span.start > 30 * 60_000) continue;
      seen.add(rid);
      const delay = [...reported].reverse().find((t) => t.delay != null)?.delay;
      booked.push({ rid, uid: service.uid });
      trains.push({
        rid,
        headcode: service.headcode || null,
        toc: service.toc || null,
        // The live feeds give the operator's code; its name is what the apps colour by.
        operator:
          operatorName(service.toc, {
            originCrs: service.origin_crs,
            destCrs: service.destination_crs,
            freight: service.service_type === "freight",
          }) || service.operator_name || null,
        origin: service.origin_name ? name(service.origin_name) : null,
        destination: service.destination_name ? name(service.destination_name) : null,
        type: service.service_type || "passenger",
        delay: delay ?? null,
        reported: reported.length > 0,
        signalled: Boolean(signal),
        points,
      });
    }
  }
  const tops = vehicleTops?.(booked);
  for (const train of trains) train.top = tops?.get(train.rid) ?? null;
  return { updated: Math.round(now / 1000), trains };
}
