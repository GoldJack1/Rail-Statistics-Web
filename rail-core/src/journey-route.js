/**
 * Journey lines for the service map's simple view: the line through points on our own rail. See rail-router.js.
 */
import { trackOverridesStamp } from "./track-overrides.js";
import { RAIL_ROUTER_REVISION, ownRailRoute, warmRailRouter } from "./rail-router.js";

export const journeyRouteRevision = () => RAIL_ROUTER_REVISION;

/** True once the network is built. */
export const journeyRouteReady = () => warmRailRouter();

const cache = new Map();

/** The line through the points, as a list of segments of `[lat, lng]` points. A miss is an empty list. */
export async function routePassengerJourney(points) {
  if (!Array.isArray(points) || points.length < 2) return [];
  const key = `${trackOverridesStamp()}|${JSON.stringify(points)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const path = await ownRailRoute(points).catch(() => null);
  const drawn = path && path.length >= 2 ? [path] : [];
  if (cache.size > 200) cache.clear();
  cache.set(key, drawn);
  return drawn;
}
