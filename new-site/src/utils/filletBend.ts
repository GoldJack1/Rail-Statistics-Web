/** A bend this sharp is a junction or a reversal, not a curve the tiles simplified. */
const FILLET_MAX_TURN = (75 * Math.PI) / 180

/**
 * Vector tiles and the rail router replace a curve with a few straight pieces,
 * so a bend is a hard corner. A short curve replaces that corner. The line
 * stays on the same track: only a modest bend is rounded, and only by a few metres.
 */
export function filletSharpBend(
  points: Array<[number, number]>,
  maxCut: number,
  minTurn = (8 * Math.PI) / 180,
  maxTurn = FILLET_MAX_TURN,
): Array<[number, number]> {
  if (points.length < 3 || maxCut < 1) return points
  const out: Array<[number, number]> = [points[0]]
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1]
    const here = points[i]
    const next = points[i + 1]
    const d1 = Math.hypot(here[0] - prev[0], here[1] - prev[1])
    const d2 = Math.hypot(next[0] - here[0], next[1] - here[1])
    if (d1 < 1 || d2 < 1) {
      out.push(here)
      continue
    }
    const v1x = (here[0] - prev[0]) / d1
    const v1y = (here[1] - prev[1]) / d1
    const v2x = (next[0] - here[0]) / d2
    const v2y = (next[1] - here[1]) / d2
    const cos = Math.min(1, Math.max(-1, v1x * v2x + v1y * v2y))
    const turn = Math.acos(cos)
    const cut = Math.min(maxCut, d1 * 0.45, d2 * 0.45)
    if (turn < minTurn || turn > maxTurn || cut < 0.5) {
      out.push(here)
      continue
    }
    const p1: [number, number] = [here[0] - v1x * cut, here[1] - v1y * cut]
    const p2: [number, number] = [here[0] + v2x * cut, here[1] + v2y * cut]
    out.push(p1)
    for (let step = 1; step <= 4; step++) {
      const t = step / 5
      const u = 1 - t
      out.push([
        u * u * p1[0] + 2 * u * t * here[0] + t * t * p2[0],
        u * u * p1[1] + 2 * u * t * here[1] + t * t * p2[1],
      ])
    }
    out.push(p2)
  }
  out.push(points[points.length - 1])
  const deduped: Array<[number, number]> = []
  for (const point of out) {
    const last = deduped[deduped.length - 1]
    if (last && Math.round(last[0]) === Math.round(point[0]) && Math.round(last[1]) === Math.round(point[1])) continue
    deduped.push(point)
  }
  return deduped.length >= 2 ? deduped : points
}
