/**
 * Journey lines for the service map's simple view: the line through points along the track, by RSRailRouter.
 * See src/rs-rail-router.
 */
import { rsRailPath, rsRailReady, rsRailRouterStamp } from "./rs-rail-router/path.js";

/** Bumped when lines are drawn differently, so a kept copy is asked for again. */
const JOURNEY_ROUTE_REVISION = 2;

export const journeyRouteRevision = () => `${JOURNEY_ROUTE_REVISION}.${rsRailRouterStamp()}`;

/** True once the graph is built. */
export const journeyRouteReady = () => rsRailReady();

const cache = new Map();

/** The line through the points, as a list of segments of `[lat, lng]` points. A miss is an empty list. */
export async function routePassengerJourney(points) {
  if (!Array.isArray(points) || points.length < 2) return [];
  const key = `${rsRailRouterStamp()}|${JSON.stringify(points)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const path = await rsRailPath(points).catch(() => null);
  const drawn = path && path.length >= 2 ? [path] : [];
  if (cache.size > 200) cache.clear();
  cache.set(key, drawn);
  return drawn;
}
