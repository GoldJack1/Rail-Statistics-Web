/**
 * A gate is a short line drawn across the tracks at a junction. A train goes
 * through the junction on whichever track its route takes, so the marker is
 * drawn where the route crosses the gate, not at one fixed point.
 */

function toXY(origin, lat, lng) {
  const cos = Math.cos((origin[0] * Math.PI) / 180);
  return [(lng - origin[1]) * 111_320 * cos, (lat - origin[0]) * 111_320];
}

function fromXY(origin, x, y) {
  const cos = Math.cos((origin[0] * Math.PI) / 180);
  return { lat: origin[0] + y / 111_320, lng: origin[1] + x / (111_320 * cos) };
}

/** A gate as `[[lat, lng], [lat, lng]]` between 5 and 600 m long, or null. */
export function readGate(value) {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const points = value.map((point) => [Number(point?.[0]), Number(point?.[1])]);
  if (!points.every(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng))) return null;
  const a = toXY(points[0], points[0][0], points[0][1]);
  const b = toXY(points[0], points[1][0], points[1][1]);
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return length >= 5 && length <= 600 ? points : null;
}

/**
 * Where `path` (`[[lat, lng], …]`) crosses the gate. If it crosses more than
 * once, the crossing nearest `near` ({ lat, lng }). Null when it does not cross.
 */
export function gateCrossing(path, gate, near) {
  if (!Array.isArray(path) || path.length < 2 || !readGate(gate)) return null;
  const origin = gate[0];
  const g1 = toXY(origin, gate[0][0], gate[0][1]);
  const g2 = toXY(origin, gate[1][0], gate[1][1]);
  const gx = g2[0] - g1[0];
  const gy = g2[1] - g1[1];
  const here = near ? toXY(origin, near.lat, near.lng) : g1;
  let best = null;
  let bestD = Infinity;
  for (let i = 1; i < path.length; i++) {
    const p1 = toXY(origin, path[i - 1][0], path[i - 1][1]);
    const p2 = toXY(origin, path[i][0], path[i][1]);
    const px = p2[0] - p1[0];
    const py = p2[1] - p1[1];
    const denom = px * gy - py * gx;
    if (Math.abs(denom) < 1e-9) continue;
    const t = ((g1[0] - p1[0]) * gy - (g1[1] - p1[1]) * gx) / denom;
    const u = ((g1[0] - p1[0]) * py - (g1[1] - p1[1]) * px) / denom;
    if (t < 0 || t > 1 || u < 0 || u > 1) continue;
    const x = p1[0] + px * t;
    const y = p1[1] + py * t;
    const d = Math.hypot(x - here[0], y - here[1]);
    if (d < bestD) {
      bestD = d;
      best = [x, y];
    }
  }
  return best ? fromXY(origin, best[0], best[1]) : null;
}
