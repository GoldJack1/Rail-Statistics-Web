export type SnapPoint = [number, number]
export type SnapLine = { id: string; points: SnapPoint[]; hidden?: boolean; source?: string }
/** `index` is the vertex, or for an edge the vertex it follows. */
export type Snapped = { lat: number; lng: number; kind: 'vertex' | 'edge'; lineId: string; index: number }

/** Metres on the ground for one screen pixel at this latitude and zoom (512 px tiles). */
export function metresPerPixel(lat: number, zoom: number): number {
  return (78271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom
}

/**
 * Where a new or moved point lands if it snaps to existing track: onto the
 * nearest vertex within `tolerancePx` (a line's end, or a bend), else onto the
 * nearest point along any line within it. A junction is a new end that meets the
 * old line exactly, so it joins. Returns null when nothing is close enough.
 * `excludeId` is the line being edited, so it does not snap to itself.
 */
export function snapToTracks(
  at: { lat: number; lng: number },
  lines: SnapLine[],
  zoom: number,
  excludeId: string | ReadonlySet<string> | null = null,
  tolerancePx = 22,
): Snapped | null {
  return snapWithin(at, lines, tolerancePx * metresPerPixel(at.lat, zoom), excludeId)
}

/** The same, with the reach in metres. */
export function snapWithin(
  at: { lat: number; lng: number },
  lines: SnapLine[],
  tolM: number,
  excludeId: string | ReadonlySet<string> | null = null,
): Snapped | null {
  const cos = Math.cos((at.lat * Math.PI) / 180)
  const mLat = 111_320
  const mLng = 111_320 * cos
  const toXY = (lat: number, lng: number): [number, number] => [(lng - at.lng) * mLng, (lat - at.lat) * mLat]
  let bestVertex: Snapped | null = null
  let bestVertexD = Infinity
  let bestEdge: Snapped | null = null
  let bestEdgeD = Infinity
  for (const line of lines) {
    const skipped = typeof excludeId === 'string' ? line.id === excludeId : excludeId?.has(line.id)
    if (skipped || line.hidden || line.source === 'hidden') continue
    const pts = line.points
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = toXY(pts[i][0], pts[i][1])
      const d = Math.hypot(x, y)
      if (d <= tolM && d < bestVertexD) {
        bestVertexD = d
        bestVertex = { lat: pts[i][0], lng: pts[i][1], kind: 'vertex', lineId: line.id, index: i }
      }
      if (i === 0) continue
      const [px, py] = toXY(pts[i - 1][0], pts[i - 1][1])
      if (Math.max(x, px) < -tolM || Math.min(x, px) > tolM || Math.max(y, py) < -tolM || Math.min(y, py) > tolM) continue
      const dx = x - px
      const dy = y - py
      const len2 = dx * dx + dy * dy
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (-px * dx - py * dy) / len2))
      const ex = px + dx * t
      const ey = py + dy * t
      const e = Math.hypot(ex, ey)
      if (e <= tolM && e < bestEdgeD) {
        bestEdgeD = e
        bestEdge = { lat: at.lat + ey / mLat, lng: at.lng + ex / mLng, kind: 'edge', lineId: line.id, index: i - 1 }
      }
    }
  }
  // A vertex wins when it is about as close as the line, so ends meet ends.
  if (bestVertex && (!bestEdge || bestVertexD <= bestEdgeD + tolM * 0.35)) return bestVertex
  return bestEdge
}

/**
 * A new track that ends partway along an old one is a junction. The route graph
 * joins lines at their points, so the old line gets a point where the new one meets
 * it. Returns the old lines with that point added, by id, for the ends of `points`.
 */
export function junctionEdits(
  points: SnapPoint[],
  lines: SnapLine[],
  ownId: string,
  reachM = 1.5,
): Record<string, SnapPoint[]> {
  const edits: Record<string, SnapPoint[]> = {}
  const working = new Map(lines.map((line) => [line.id, line.points]))
  for (const end of [points[0], points[points.length - 1]]) {
    if (!end) continue
    const hit = snapWithin(
      { lat: end[0], lng: end[1] },
      [...working].map(([id, pts]) => ({ id, points: pts })),
      reachM,
      ownId,
    )
    if (!hit || hit.kind !== 'edge') continue
    const pts = working.get(hit.lineId)
    if (!pts) continue
    const next: SnapPoint[] = [...pts.slice(0, hit.index + 1), [end[0], end[1]], ...pts.slice(hit.index + 1)]
    working.set(hit.lineId, next)
    edits[hit.lineId] = next
  }
  return edits
}

export type LinkedVertex = { id: string; index: number }

/**
 * Other lines' points that sit on `point`: where lines join at a junction or
 * end to end. Moving one means moving all, or the track splits into sections.
 */
export function linkedVertices(
  point: SnapPoint,
  lines: SnapLine[],
  ownId: string,
  reachM = 1.5,
): LinkedVertex[] {
  const cos = Math.cos((point[0] * Math.PI) / 180)
  const found: LinkedVertex[] = []
  for (const line of lines) {
    if (line.id === ownId || line.hidden || line.source === 'hidden') continue
    line.points.forEach((other, index) => {
      const dx = (other[1] - point[1]) * 111_320 * cos
      const dy = (other[0] - point[0]) * 111_320
      if (Math.hypot(dx, dy) <= reachM) found.push({ id: line.id, index })
    })
  }
  return found
}
