/**
 * Which side of the line each track runs on.
 *
 * Trains run on the left (in Great Britain, see runsOnLeft). Where two tracks run side by side, a train on the right-hand one is on the wrong side
 * and uses the other track when a crossover lets it. For each edge this works out how much of it, in each direction,
 * has another track close beside it on its left and none on its right: that part is the right-hand track of a pair.
 * A track with a track on both sides is in the middle of three or more, and one with none beside it is on its own,
 * so neither is on the wrong side.
 *
 * Tracks are beside each other when they are between SIDE_MIN_M and SIDE_MAX_M apart and within SIDE_MAX_DEGREES of
 * parallel. It is worked out once when the graph is built, from the geometry alone.
 */
import { FLAG } from "./way-attributes.js";

export const SIDE_MIN_M = 2;
export const SIDE_MAX_M = 15;
export const SIDE_MAX_DEGREES = 20;
/** One place is looked at for about this much of an edge. */
const SAMPLE_M = 40;
/** An edge shorter than this has no side of its own. */
const MIN_EDGE_M = 5;

/**
 * Trains run on the left in Great Britain only. The graph also holds northern France, Belgium and the Netherlands,
 * where they run on the right, so a track there is never marked as the wrong side. Britain is told apart from the
 * continent by position: nothing east of the Kent coast (lng 1.6) or on the French side of the Channel (south of
 * lat 50.95 and east of lng 1.0) is British.
 */
export function runsOnLeft(lat, lng) {
  if (lng >= 1.6) return false;
  return lat >= 50.95 || lng < 1.0;
}

const MAX_SINE = Math.sin((SIDE_MAX_DEGREES * Math.PI) / 180);

/**
 * The fraction of each edge, from 0 to 255, on the right-hand track of a pair when it is run forward and when it is
 * run backward. Returns `{ forward, backward }`, one number per edge.
 */
export function computeSides(graph) {
  const forward = new Array(graph.edgeCount).fill(0);
  const backward = new Array(graph.edgeCount).fill(0);

  for (let edge = 0; edge < graph.edgeCount; edge++) {
    const length = graph.length[edge];
    if (length < MIN_EDGE_M || graph.flags[edge] & (FLAG.SERVICE | FLAG.CROSSOVER)) continue;

    const samples = Math.max(1, Math.round(length / SAMPLE_M));
    let wrongForward = 0;
    let wrongBackward = 0;
    for (let k = 0; k < samples; k++) {
      const [lat, lng, east, north] = graph.frameAt(edge, ((k + 0.5) / samples) * length);
      if (east === 0 && north === 0) continue;
      if (!runsOnLeft(lat, lng)) continue;
      const beside = graph.sidesAt(lat, lng, east, north, edge, SIDE_MIN_M, SIDE_MAX_M, MAX_SINE);
      // Another track on the left only: going forward this is the right-hand track. On the right only: going back.
      if (beside === 1) wrongForward++;
      else if (beside === 2) wrongBackward++;
    }
    forward[edge] = Math.round((255 * wrongForward) / samples);
    backward[edge] = Math.round((255 * wrongBackward) / samples);
  }
  return { forward, backward };
}
