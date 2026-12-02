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

/**
 * Stations beyond the Channel Tunnel. The UK TIPLOC file has no usable position for them: Paris Nord, Brussels Midi
 * and Marne-la-Vallée sit at a placeholder in Folkestone, and Lille, Rotterdam and Amsterdam are missing.
 */
const CONTINENTAL = [
  { tiplocs: ["PARISND"], crs: ["PBN"], names: ["PARIS NORD", "PARIS GARE DU NORD", "PARIS NORD RAIL STATION"], lat: 48.8805227, lng: 2.3547846 },
  { tiplocs: ["LILLE"], crs: ["LIU"], names: ["LILLE EUROPE", "LILLE NORD EUROPE"], lat: LILLE_EUROPE.lat, lng: LILLE_EUROPE.lng },
  { tiplocs: ["BRUXMID"], crs: ["BXS"], names: ["BRUXELLES MIDI", "BRUSSELS MIDI", "BRUSSELS MIDI ZUID", "BRUXELLES MIDI ZUID"], lat: 50.8359803, lng: 4.3361404 },
  { tiplocs: ["ROTTCS"], crs: ["ROT"], names: ["ROTTERDAM CS", "ROTTERDAM CENTRAAL", "ROTTERDAM CENTRAL"], lat: 51.9250583, lng: 4.4692308 },
  { tiplocs: ["AMSTDAM"], crs: ["AMS"], names: ["AMSTERDAM CS", "AMSTERDAM CENTRAAL", "AMSTERDAM CENTRAL"], lat: 52.3791235, lng: 4.9007656 },
  { tiplocs: ["MARNELV"], crs: ["MCK"], names: ["MARNE LA VALLEE", "MARNE LA VALLEE CHESSY"], lat: 48.8697031, lng: 2.7826439 },
];

const normName = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

/** The position of a continental station, from its TIPLOC, CRS or name, or null for anywhere else. */
export function continentalCoordinate({ tiploc, crs, name } = {}) {
  let tip = String(tiploc || "").trim().toUpperCase();
  if (tip.startsWith("9100") && tip.length > 4) tip = tip.slice(4);
  const code = String(crs || "").trim().toUpperCase();
  const label = normName(name);
  for (const place of CONTINENTAL) {
    if ((tip && place.tiplocs.includes(tip)) || (code && place.crs.includes(code)) || (label && place.names.includes(label))) {
      return { lat: place.lat, lng: place.lng };
    }
  }
  return null;
}
