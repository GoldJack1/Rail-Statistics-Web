// Server copy of new-site/src/utils/curveLine.ts.
// Rebuild with: cd new-site && ./node_modules/.bin/esbuild src/utils/curveLine.ts --bundle --format=esm --platform=neutral --log-level=warning > /tmp/c.js, then keep this header
// src/utils/curveLine.ts
var DEG = Math.PI / 180;
function heading(a, b) {
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}
function turnBetween(h1, h2) {
  let d = Math.abs(h2 - h1);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return d;
}
function sample(p0, p1, p2, p3, steps, out) {
  const knot = (a, b) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])) || 1e-6;
  const t0 = 0;
  const t1 = t0 + knot(p0, p1);
  const t2 = t1 + knot(p1, p2);
  const t3 = t2 + knot(p2, p3);
  for (let s = 1; s < steps; s++) {
    const t = t1 + (t2 - t1) * s / steps;
    const mix = (a, b, ta, tb) => {
      const w = (t - ta) / (tb - ta);
      return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
    };
    const a1 = mix(p0, p1, t0, t1);
    const a2 = mix(p1, p2, t1, t2);
    const a3 = mix(p2, p3, t2, t3);
    const b1 = mix(a1, a2, t0, t2);
    const b2 = mix(a2, a3, t1, t3);
    out.push(mix(b1, b2, t1, t2));
  }
}
function curveLine(points, options = {}) {
  if (points.length < 3) return points;
  const maxBreak = (options.maxBreakDeg ?? 60) * DEG;
  const minBend = (options.minBendDeg ?? 0.5) * DEG;
  const stepM = options.stepM ?? 8;
  const out = [points[0]];
  let from = 0;
  const flush = (to) => {
    const piece = points.slice(from, to + 1);
    for (let i = 0; i + 1 < piece.length; i++) {
      const p1 = piece[i];
      const p2 = piece[i + 1];
      const p0 = i > 0 ? piece[i - 1] : [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
      const p3 = i + 2 < piece.length ? piece[i + 2] : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
      const along = heading(p1, p2);
      const bends = Math.max(
        i > 0 ? turnBetween(heading(p0, p1), along) : 0,
        i + 2 < piece.length ? turnBetween(along, heading(p2, p3)) : 0
      );
      if (bends >= minBend) {
        const length = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        sample(p0, p1, p2, p3, Math.min(12, Math.max(2, Math.ceil(length / stepM))), out);
      }
      out.push(p2);
    }
    from = to;
  };
  for (let i = 1; i < points.length - 1; i++) {
    if (turnBetween(heading(points[i - 1], points[i]), heading(points[i], points[i + 1])) > maxBreak) flush(i);
  }
  flush(points.length - 1);
  return out;
}
export {
  curveLine
};
