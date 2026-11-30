export type LatLngPair = [number, number]
export type Gate = [LatLngPair, LatLngPair]

/** The middle of the line drawn across the tracks. */
export function gateMidpoint(gate: Gate): { lat: number; lng: number } {
  return { lat: (gate[0][0] + gate[1][0]) / 2, lng: (gate[0][1] + gate[1][1]) / 2 }
}

/** The nearest point to `at` on the line between the gate's two points. */
export function projectOnGate(at: { lat: number; lng: number }, gate: Gate): { lat: number; lng: number } {
  const cos = Math.cos((gate[0][0] * Math.PI) / 180)
  const ax = gate[0][1] * cos
  const ay = gate[0][0]
  const dx = gate[1][1] * cos - ax
  const dy = gate[1][0] - ay
  const len2 = dx * dx + dy * dy
  if (len2 === 0) return { lat: gate[0][0], lng: gate[0][1] }
  const t = Math.max(0, Math.min(1, ((at.lng * cos - ax) * dx + (at.lat - ay) * dy) / len2))
  return { lat: gate[0][0] + (gate[1][0] - gate[0][0]) * t, lng: gate[0][1] + (gate[1][1] - gate[0][1]) * t }
}
