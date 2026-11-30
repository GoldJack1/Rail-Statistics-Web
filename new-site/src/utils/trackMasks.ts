export type MaskPoint = [number, number]

type Mask = { points: MaskPoint[]; south: number; north: number; west: number; east: number }

let masks: Mask[] = []

/** The old track of lines that were reshaped or hidden by hand, as `[lat, lng]` points. */
export function setTrackMasks(lines: MaskPoint[][]): void {
  const pad = 0.0002
  masks = lines
    .filter((points) => points.length >= 2)
    .map((points) => {
      let south = Infinity
      let north = -Infinity
      let west = Infinity
      let east = -Infinity
      for (const [lat, lng] of points) {
        south = Math.min(south, lat)
        north = Math.max(north, lat)
        west = Math.min(west, lng)
        east = Math.max(east, lng)
      }
      return { points, south: south - pad, north: north + pad, west: west - pad, east: east + pad }
    })
}

export function hasTrackMasks(): boolean {
  return masks.length > 0
}

function metresToSegment(p: MaskPoint, a: MaskPoint, b: MaskPoint): number {
  const cos = Math.cos((p[0] * Math.PI) / 180)
  const px = p[1] * 111_320 * cos
  const py = p[0] * 110_540
  const ax = a[1] * 111_320 * cos
  const ay = a[0] * 110_540
  const dx = b[1] * 111_320 * cos - ax
  const dy = b[0] * 110_540 - ay
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2))
  return Math.hypot(px - ax - dx * t, py - ay - dy * t)
}

function onMask(point: MaskPoint, nearM: number): boolean {
  for (const mask of masks) {
    if (point[0] < mask.south || point[0] > mask.north || point[1] < mask.west || point[1] > mask.east) continue
    for (let i = 1; i < mask.points.length; i++) {
      if (metresToSegment(point, mask.points[i - 1], mask.points[i]) <= nearM) return true
    }
  }
  return false
}

/**
 * A line with the stretches that ran along masked track taken out. What is left is the runs of points
 * clear of it, so a line that only partly overlapped keeps its other part. A run of one point is dropped.
 */
export function clipLineByMasks<T>(points: T[], toLatLng: (point: T) => MaskPoint, nearM = 6): T[][] {
  if (!masks.length) return [points]
  const runs: T[][] = []
  let run: T[] = []
  let removed = false
  for (const point of points) {
    if (onMask(toLatLng(point), nearM)) {
      removed = true
      if (run.length >= 2) runs.push(run)
      run = []
    } else {
      run.push(point)
    }
  }
  if (run.length >= 2) runs.push(run)
  return removed ? runs : [points]
}
