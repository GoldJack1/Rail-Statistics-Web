/**
 * The miles on a service's stop list, measured along the line RSRailRouter draws for it.
 *
 * The line is the one the service map draws: through the stops the train calls at, on their booked platforms, and
 * through Lille Europe for a Eurostar that runs on to the continent. Every other place on the list, a pass or a stop the line did not reach, is
 * put on the line where it lies, so the distances add up to the length of the drawn route.
 */
import { continentalCoordinate } from "./eurostar.js";
import { serviceRoute } from "./service-route.js";

/** A place further than this from the line is not on it. */
const CALL_OFF_M = 1500;
const PASS_OFF_M = 400;
/** Of the vertices close to the nearest one, the first along the line is the place. */
const NEAREST_SLACK_M = 40;

const metres = (a, b) => {
  const lat = ((a[0] + b[0]) / 2) * (Math.PI / 180);
  return Math.hypot((b[0] - a[0]) * 111_320, (b[1] - a[1]) * 111_320 * Math.cos(lat));
};

/**
 * Metres from the start of `path` to each place, walking forward so a later place cannot land on an earlier part of
 * the line. `places` are `{ lat, lng, off }` or null; the answer has null where a place is not on the line.
 */
export function alongPath(path, places) {
  const walked = [0];
  for (let i = 1; i < path.length; i++) walked.push(walked[i - 1] + metres(path[i - 1], path[i]));
  let from = 0;
  return places.map((place) => {
    if (!place) return null;
    const here = [place.lat, place.lng];
    let best = Infinity;
    for (let i = from; i < path.length; i++) best = Math.min(best, metres(here, path[i]));
    if (best > place.off) return null;
    for (let i = from; i < path.length; i++) {
      if (metres(here, path[i]) <= best + NEAREST_SLACK_M) {
        from = i;
        return walked[i];
      }
    }
    return null;
  });
}

/**
 * `{ leg_m, cum_m }` for each call, or null when no line can be drawn through the service. `calls` are
 * `{ tiploc, crs, name, pass, platform, path, line }`, in running order, `locate(call)` gives `{ lat, lng }` for a
 * call or null, and `draw` answers as `serviceRoute` does. The line is kept by `serviceRoute` for the next time the
 * same service is opened.
 */
export async function railMiles(calls, locate, { draw = serviceRoute, toc = "" } = {}) {
  const placed = calls.map((call) => {
    const at = continentalCoordinate(call) ?? locate(call);
    return at && Number.isFinite(at.lat) && Number.isFinite(at.lng) ? at : null;
  });
  const stops = [];
  calls.forEach((call, i) => {
    if (!placed[i]) return;
    stops.push({
      index: i,
      lat: placed[i].lat,
      lng: placed[i].lng,
      crs: call.crs || "",
      tpl: call.tiploc || "",
      calling: !call.pass,
      kind: call.pass ? "pass" : "stop",
      platform: call.platform || "",
      path: call.path || "",
      line: call.line || "",
    });
  });
  if (stops.filter((stop) => stop.calling).length < 2) return null;
  const drawn = await draw({ toc, stops });
  const path = drawn?.path;
  if (!Array.isArray(path) || path.length < 2 || drawn.pending) return null;

  const along = alongPath(
    path,
    calls.map((call, i) => (placed[i] ? { ...placed[i], off: call.pass ? PASS_OFF_M : CALL_OFF_M } : null)),
  );
  // The run must start on the line, or the distances measure nothing.
  const first = calls.findIndex((call, i) => !call.pass && placed[i]);
  if (along[first] === null) return null;
  const base = along[first];
  let lastCum = 0;
  return along.map((at, i) => {
    // A place that cannot be put on the line has no distance; repeating the one before would be a made-up figure.
    if (at === null) return { leg_m: null, cum_m: i === 0 ? 0 : null };
    const cum = Math.max(at - base, lastCum);
    const leg = i === 0 || i <= first ? null : cum - lastCum;
    lastCum = cum;
    return { leg_m: leg, cum_m: cum };
  });
}
