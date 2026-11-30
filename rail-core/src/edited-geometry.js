/**
 * A route from the public rail router follows the imported track. Where that track was reshaped by
 * hand, the part of the route that ran along it is laid along the edited line instead, so a service
 * line follows the corrected geometry. Pure functions over `[lat, lng]` points.
 */

function toXY(origin, point) {
  const cos = Math.cos((origin[0] * Math.PI) / 180);
  return [(point[1] - origin[1]) * 111_320 * cos, (point[0] - origin[0]) * 110_540];
}

function fromXY(origin, x, y) {
  const cos = Math.cos((origin[0] * Math.PI) / 180);
  return [origin[0] + y / 110_540, origin[1] + x / (111_320 * cos)];
}

/** The nearest spot on a line to `point`: metres along it, how far away, and the spot. */
export function projectOnLine(line, point) {
  const origin = line[0];
  const p = toXY(origin, point);
  let along = 0;
  let best = { along: 0, away: Infinity, point: line[0] };
  let prev = toXY(origin, line[0]);
  for (let i = 1; i < line.length; i++) {
    const cur = toXY(origin, line[i]);
    const dx = cur[0] - prev[0];
    const dy = cur[1] - prev[1];
    const len = Math.hypot(dx, dy);
    const len2 = len * len;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - prev[0]) * dx + (p[1] - prev[1]) * dy) / len2));
    const x = prev[0] + dx * t;
    const y = prev[1] + dy * t;
    const away = Math.hypot(p[0] - x, p[1] - y);
    if (away < best.away) best = { along: along + len * t, away, point: fromXY(origin, x, y) };
    along += len;
    prev = cur;
  }
  return best;
}

/** The edited line between two distances along it, from `from` to `to`, in that direction. */
function between(line, from, to) {
  const origin = line[0];
  const xy = line.map((point) => toXY(origin, point));
  const cumulative = [0];
  for (let i = 1; i < xy.length; i++) cumulative.push(cumulative[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const at = (distance) => {
    for (let i = 1; i < cumulative.length; i++) {
      if (distance <= cumulative[i]) {
        const span = cumulative[i] - cumulative[i - 1];
        const t = span === 0 ? 0 : (distance - cumulative[i - 1]) / span;
        return fromXY(origin, xy[i - 1][0] + (xy[i][0] - xy[i - 1][0]) * t, xy[i - 1][1] + (xy[i][1] - xy[i - 1][1]) * t);
      }
    }
    return line[line.length - 1];
  };
  const out = [at(lo)];
  for (let i = 0; i < line.length; i++) if (cumulative[i] > lo && cumulative[i] < hi) out.push(line[i]);
  out.push(at(hi));
  return from <= to ? out : out.reverse();
}

function bounds(line, pad) {
  let south = Infinity;
  let north = -Infinity;
  let west = Infinity;
  let east = -Infinity;
  for (const [lat, lng] of line) {
    south = Math.min(south, lat);
    north = Math.max(north, lat);
    west = Math.min(west, lng);
    east = Math.max(east, lng);
  }
  return { south: south - pad, north: north + pad, west: west - pad, east: east + pad };
}

/**
 * `pairs` are `{ original, edited }`, both `[lat, lng]` lines. Route points that run along an
 * original line (two or more in a row within `nearM`) are replaced by the edited line between
 * where the run enters and leaves it. Returns the route unchanged when nothing matches.
 */
export function substituteEdited(path, pairs, nearM = 12) {
  let route = path;
  const pad = 0.0005;
  for (const { original, edited } of pairs) {
    if (!Array.isArray(original) || original.length < 2 || !Array.isArray(edited) || edited.length < 2) continue;
    const box = bounds(original, pad);
    const maybe = route.some(([lat, lng]) => lat >= box.south && lat <= box.north && lng >= box.west && lng <= box.east);
    if (!maybe) continue;
    const on = route.map((point) => projectOnLine(original, point).away <= nearM);
    const runs = [];
    for (let i = 0; i < route.length; i++) {
      if (!on[i]) continue;
      let j = i;
      while (j + 1 < route.length && on[j + 1]) j += 1;
      if (j > i) runs.push([i, j]);
      i = j;
    }
    for (const [i, j] of runs.reverse()) {
      const s = projectOnLine(edited, route[i]);
      const t = projectOnLine(edited, route[j]);
      if (s.away > nearM * 2 || t.away > nearM * 2 || s.along === t.along) continue;
      route = [...route.slice(0, i), ...between(edited, s.along, t.along), ...route.slice(j + 1)];
    }
  }
  return route;
}
