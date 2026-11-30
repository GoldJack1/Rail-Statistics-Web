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

const MAX_GATE_POINTS = 20;

/**
 * A gate as 2 to 20 `[lat, lng]` points, a line that may bend, between 5 and
 * 1500 m long in all. Null when it is not one.
 */
export function readGate(value) {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_GATE_POINTS) return null;
  const points = value.map((point) => [Number(point?.[0]), Number(point?.[1])]);
  if (!points.every(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng))) return null;
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const a = toXY(points[0], points[i - 1][0], points[i - 1][1]);
    const b = toXY(points[0], points[i][0], points[i][1]);
    length += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return length >= 5 && length <= 1500 ? points : null;
}

/**
 * Where `path` (`[[lat, lng], …]`) crosses the gate. If it crosses more than
 * once, the crossing nearest `near` ({ lat, lng }). Null when it does not cross.
 */
export function gateCrossing(path, gate, near) {
  if (!Array.isArray(path) || path.length < 2 || !readGate(gate)) return null;
  const origin = gate[0];
  const line = gate.map((point) => toXY(origin, point[0], point[1]));
  const here = near ? toXY(origin, near.lat, near.lng) : line[0];
  const route = path.map((point) => toXY(origin, point[0], point[1]));
  let best = null;
  let bestD = Infinity;
  for (let g = 1; g < line.length; g++) {
    const g1 = line[g - 1];
    const gx = line[g][0] - g1[0];
    const gy = line[g][1] - g1[1];
    for (let i = 1; i < route.length; i++) {
      const p1 = route[i - 1];
      const px = route[i][0] - p1[0];
      const py = route[i][1] - p1[1];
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
  }
  return best ? fromXY(origin, best[0], best[1]) : null;
}
