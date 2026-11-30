export type LatLngPair = [number, number]
/** A line drawn across the tracks: 2 to 20 points. */
export type Gate = LatLngPair[]

export const GATE_MAX_POINTS = 20

function toXY(origin: LatLngPair, point: LatLngPair): [number, number] {
  const cos = Math.cos((origin[0] * Math.PI) / 180)
  return [(point[1] - origin[1]) * 111_320 * cos, (point[0] - origin[0]) * 111_320]
}

function fromXY(origin: LatLngPair, x: number, y: number): { lat: number; lng: number } {
  const cos = Math.cos((origin[0] * Math.PI) / 180)
  return { lat: origin[0] + y / 111_320, lng: origin[1] + x / (111_320 * cos) }
}

/** The point halfway along the line, by length. */
export function gateMidpoint(gate: Gate): { lat: number; lng: number } {
  const origin = gate[0]
  const xy = gate.map((point) => toXY(origin, point))
  const lengths: number[] = []
  let total = 0
  for (let i = 1; i < xy.length; i++) {
    const length = Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1])
    lengths.push(length)
    total += length
  }
  let left = total / 2
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i] || i === lengths.length - 1) {
      const t = lengths[i] === 0 ? 0 : Math.min(1, left / lengths[i])
      return fromXY(origin, xy[i][0] + (xy[i + 1][0] - xy[i][0]) * t, xy[i][1] + (xy[i + 1][1] - xy[i][1]) * t)
    }
    left -= lengths[i]
  }
  return { lat: origin[0], lng: origin[1] }
}

/** The nearest point to `at` anywhere along the line. */
export function projectOnGate(at: { lat: number; lng: number }, gate: Gate): { lat: number; lng: number } {
  const origin = gate[0]
  const xy = gate.map((point) => toXY(origin, point))
  const here = toXY(origin, [at.lat, at.lng])
  let best: [number, number] = xy[0]
  let bestD = Infinity
  for (let i = 1; i < xy.length; i++) {
    const dx = xy[i][0] - xy[i - 1][0]
    const dy = xy[i][1] - xy[i - 1][1]
    const len2 = dx * dx + dy * dy
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((here[0] - xy[i - 1][0]) * dx + (here[1] - xy[i - 1][1]) * dy) / len2))
    const x = xy[i - 1][0] + dx * t
    const y = xy[i - 1][1] + dy * t
    const d = Math.hypot(here[0] - x, here[1] - y)
    if (d < bestD) {
      bestD = d
      best = [x, y]
    }
  }
  return fromXY(origin, best[0], best[1])
}
