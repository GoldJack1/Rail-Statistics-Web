/**
 * RSRailRouter as a function: a line along the track through some points. This is what the service map and the
 * journey lines call.
 *
 * Points are `[lat, lng]`, and may carry flags as a third item:
 *   `{ flex: true }`  a station's position with no platform known: the nearest track of a pair beside it will do.
 *   `{ gate }`        a junction the route only needs to pass: it is not a stop, so a train does not turn back there.
 *   `{ pass }`        an exact platform the train runs through without stopping: placed like a platform, not turned back at.
 * A point without flags is a platform or other exact spot. Every point but a gate or a pass may be turned back at, as a train
 * does at a terminus or where a service reverses.
 *
 * The line comes back as `[lat, lng]` points, or null when the stops cannot be joined. A stop in the middle that the
 * track cannot reach is left out, so the line still follows the track, and the line is refused when it stops
 * looking like the journey.
 */
import { rsRailRouter, rsRailRouterStamp } from "./rs-rail-route.js";

/** A whole line may be this much longer than the chain of its stops, plus a little. */
const ROUTE_SLACK = 1.5;
const ROUTE_SLACK_M = 2000;
/** How many stops may be left out before the line is not used, as a share of all of them. */
const MAX_LEFT_OUT = 0.15;
const MAX_TRIES = 6;

const metres = (a, b) => {
  const lat = ((a[0] + b[0]) / 2) * (Math.PI / 180);
  return Math.hypot((b[0] - a[0]) * 111_320, (b[1] - a[1]) * 111_320 * Math.cos(lat));
};

const lengthOf = (points) => {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += metres(points[i - 1], points[i]);
  return total;
};

/** The request for the points: soft where the exact track is not known, and no turning back at a gate. */
export function requestFor(points, { relaxed = false, soften = null, profile = "train" } = {}) {
  return {
    points: points.map((p) => [p[0], p[1]]),
    modes: points.map((p, i) => (relaxed || soften?.has(i) || p[2]?.flex || p[2]?.gate ? "soft" : "hard")),
    reverse: points.map((p) => !p[2]?.gate && !p[2]?.pass),
    profile,
  };
}

/** Which stop an error blames, 0-based, so it can be left out. Null when the first or last stop is to blame. */
function stuckStop(error, count) {
  const leg = /^No route between stop (\d+) and stop (\d+)/.exec(error);
  if (leg) {
    const [first, second] = [Number(leg[1]) - 1, Number(leg[2]) - 1];
    if (second < count - 1) return second;
    return first > 0 ? first : null;
  }
  const snap = /of stop (\d+)$/.exec(error);
  if (snap) {
    const at = Number(snap[1]) - 1;
    return at > 0 && at < count - 1 ? at : null;
  }
  return null;
}

/** A leg is the long way round when its exact stops make it this much longer than the same leg on soft stops. */
const LEG_SLACK = 1.25;
const LEG_SLACK_M = 1500;

/**
 * The stops that send a leg the long way. An exact platform position can sit on a track that only reaches the stop
 * from the wrong side, and the line then runs on for tens of kilometres and back. Each leg is compared with the
 * same leg on soft stops, and the stops at the ends of one that is much longer are asked for soft instead.
 */
function stopsToSoften(router, list, routed, profile) {
  if (!routed.legM || routed.legM.length === 0) return null;
  const soft = router.route(requestFor(list, { relaxed: true, profile }));
  if (soft.error || !soft.legM) return null;
  const soften = new Set();
  routed.legM.forEach((metres, leg) => {
    if (metres > soft.legM[leg] * LEG_SLACK + LEG_SLACK_M) {
      soften.add(leg);
      soften.add(leg + 1);
    }
  });
  return soften.size ? soften : null;
}

/** `{ path, leftOut }` for the points, or `{ error }`. */
function drawn(router, points, relaxed, profile) {
  let list = points;
  let leftOut = 0;
  for (let tries = 0; tries < MAX_TRIES; tries++) {
    let routed = router.route(requestFor(list, { relaxed, profile }));
    if (!routed.error && !relaxed) {
      const soften = stopsToSoften(router, list, routed, profile);
      if (soften) {
        const again = router.route(requestFor(list, { soften, profile }));
        if (!again.error && again.distanceM < routed.distanceM) {
          console.log(`rs rail route: ${soften.size} stops asked for soft, ${Math.round(routed.distanceM)} m became ${Math.round(again.distanceM)} m`);
          routed = again;
        }
      }
    }
    if (!routed.error) {
      // `[from, to, km/h]` by point index. Not enumerable, so it is not sent on with the line.
      Object.defineProperty(routed.coordinates, "speeds", { value: routed.details?.max_speed ?? [] });
      return { path: routed.coordinates, leftOut };
    }
    const blame = stuckStop(routed.error, list.length);
    if (blame === null) return { error: routed.error };
    console.log(`rs rail route: stop ${blame} (${list[blame].slice(0, 2).join(",")}) left out, ${routed.error}`);
    leftOut++;
    list = list.filter((_, i) => i !== blame);
  }
  return { error: "too many stops left out" };
}

/** The line through the points along the track, or null. */
export async function rsRailPath(points) {
  return lineThrough(rsRailRouter(), points);
}

/**
 * `rsRailPath` on a given router, which is anything with a `route(request)` that answers as RSRailRouter does.
 * When the exact spots give no sensible line, as when a station pin sits on a track that leads nowhere, it is drawn
 * again with every stop on the nearest track that will do.
 */
export function lineThrough(router, points) {
  if (!router || !Array.isArray(points) || points.length < 2) return null;
  const exact = points.some((p) => !p[2]?.flex && !p[2]?.gate);
  const onRail = attempt(router, points, false, "train") ?? (exact ? attempt(router, points, true, "train") : null);
  if (onRail) return onRail;
  // Metros, light railways and trams are not railway in OpenStreetMap. A service that has no line on the railway is
  // tried on all the track there is, so the Tyne and Wear Metro or the Docklands Light Railway is still drawn.
  for (const profile of ["metro", "all"]) {
    const found = attempt(router, points, false, profile) ?? (exact ? attempt(router, points, true, profile) : null);
    if (found) return found;
  }
  return null;
}

function attempt(router, points, relaxed, profile = "train") {
  const result = drawn(router, points, relaxed, profile);
  if (result.error) {
    console.log(`rs rail route: no line${relaxed ? " (soft)" : ""}, ${result.error}`);
    return null;
  }
  const chain = lengthOf(points);
  const line = lengthOf(result.path);
  if (line > chain * ROUTE_SLACK + ROUTE_SLACK_M) {
    console.log(`rs rail route: refused${relaxed ? " (soft)" : ""}, ${Math.round(line)} m for stops ${Math.round(chain)} m apart`);
    return null;
  }
  if (result.leftOut > Math.max(2, Math.floor(points.length * MAX_LEFT_OUT))) {
    console.log(`rs rail route: refused${relaxed ? " (soft)" : ""}, ${result.leftOut} of ${points.length} stops left out`);
    return null;
  }
  return result.path;
}

/** True once the graph is built and read. */
export const rsRailReady = () => Promise.resolve(rsRailRouter() !== null);

/** Changes when the graph is rebuilt, so a kept line is drawn again. */
export { rsRailRouterStamp };
