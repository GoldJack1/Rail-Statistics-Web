/**
 * Eurostar services reach Paris, Brussels and Amsterdam on the high-speed lines through Lille Europe: the line from
 * the Channel Tunnel to Lille is shared, and Paris and Brussels branch off it there. A service that does not call at
 * Lille still goes that way, so Lille Europe is a point its line runs through, between the tunnel and the first stop
 * beyond Lille.
 */

/** Lille Europe station. */
export const LILLE_EUROPE = Object.freeze({ lat: 50.6360451, lng: 3.0712488 });
/**
 * Where the high-speed line runs past Lille Europe, 440 m from the station pin. The Paris, Brussels and Amsterdam
 * routes all go through this point. The point to route through is this one and not the station's pin, which sits on a
 * platform track that the line cannot be followed on from.
 */
export const LILLE_LINE = Object.freeze({ lat: 50.63783, lng: 3.07689 });
/** A stop this close to Lille Europe is Lille Europe. */
const AT_LILLE_M = 8000;
/** East of the Channel Tunnel's French portal, so on the continent. */
const CONTINENT_LNG = 1.8;

function metres(a, b) {
  const lat = ((a.lat + b.lat) / 2) * (Math.PI / 180);
  return Math.hypot((b.lat - a.lat) * 111_320, (b.lng - a.lng) * 111_320 * Math.cos(lat));
}

/**
 * The route points with Lille Europe put in where a service runs on beyond it. `vias` are `{ lat, lng, … }` in the order
 * the train runs. Nothing is added to a service that stays in Britain, ends at Lille, or already calls there.
 * Lille is passed, not stopped at: the point is on the high-speed line and flagged so the router does not turn back there.
 */
export function withLilleEuropeVia(vias) {
  if (vias.some((via) => metres(via, LILLE_EUROPE) <= AT_LILLE_M)) return vias;
  const beyond = vias.findIndex((via) => via.lng >= CONTINENT_LNG);
  // Nothing on the continent, or the first stop there is where the line begins.
  if (beyond <= 0) return vias;
  // A train reaches the continent from Britain: Lille goes just before its first continental stop.
  const lille = { ...LILLE_LINE, loose: { ...LILLE_LINE }, call: false, index: -1, gate: true };
  return [...vias.slice(0, beyond), lille, ...vias.slice(beyond)];
}
