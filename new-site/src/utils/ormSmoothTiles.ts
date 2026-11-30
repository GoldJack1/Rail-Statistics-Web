import { VectorTile } from '@mapbox/vector-tile'
import { fromVectorTileJs } from '@maplibre/vt-pbf'
import * as maplibregl from 'maplibre-gl'
import Pbf from 'pbf'
import { filletSharpBend } from './filletBend'
import { clipLineByMasks, hasTrackMasks } from './trackMasks'

const EARTH_M = 40_075_016.686
/** Same curve the route line uses, so the tracks and the journey bend together. */
const TRACK_FILLET_M = 28

type TilePoint = { x: number; y: number }
type LineFeature = {
  type: number
  loadGeometry: () => TilePoint[][]
}

let ready = false

function tileLatitude(z: number, y: number): number {
  const n = 2 ** z
  return Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / n)))
}

/** Where a point in a tile is on the ground. */
function tilePointLatLng(z: number, x: number, y: number, extent: number, point: TilePoint): [number, number] {
  const n = 2 ** z
  const lng = ((x + point.x / extent) / n) * 360 - 180
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + point.y / extent)) / n))) * 180) / Math.PI
  return [lat, lng]
}

function filletTile(buffer: ArrayBuffer, z: number, x: number, y: number): Uint8Array {
  const tile = new VectorTile(new Pbf(buffer))
  for (const layer of Object.values(tile.layers)) {
    const extent = layer.extent || 4096
    const tileMetres = (EARTH_M * Math.cos(tileLatitude(z, y))) / 2 ** z
    const maxCut = (TRACK_FILLET_M * extent) / tileMetres
    for (let index = 0; index < layer.length; index += 1) {
      const feature = layer.feature(index) as LineFeature
      if (feature.type !== 2) continue
      let source = feature.loadGeometry()
      // Old track of a line that was reshaped or hidden by hand is taken out, at street scale and closer.
      if (z >= 8 && hasTrackMasks()) {
        source = source.flatMap((ring) => clipLineByMasks(ring, (point) => tilePointLatLng(z, x, y, extent, point)))
      }
      const rings = source.map((ring) => {
        const smoothed = filletSharpBend(ring.map((point) => [point.x, point.y] as [number, number]), maxCut)
        return smoothed.map(([px, yPoint]) => ({ x: Math.round(px), y: Math.round(yPoint) }))
      })
      feature.loadGeometry = () => rings
    }
  }
  return fromVectorTileJs(tile)
}

function emptyTile(): Uint8Array {
  return fromVectorTileJs({
    layers: {
      empty: {
        version: 2,
        name: 'empty',
        extent: 4096,
        length: 0,
        feature: () => ({ type: 0, properties: {}, id: undefined, extent: 4096, loadGeometry: () => [] }),
      },
    },
  })
}

function parseSmoothTile(url: string): { upstream: string; z: number; x: number; y: number } | null {
  const path = url.replace(/^smoothorm:\/\//, '').split('?')[0]
  const parts = path.split('/')
  const y = Number(parts.at(-1))
  const x = Number(parts.at(-2))
  const z = Number(parts.at(-3))
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 0) return null
  return { upstream: `https://openrailwaymap.app/${path}`, z, x, y }
}

/** Fetches OpenRailwayMap tiles and rounds the hard corners the tiles leave in a curve. */
export function ensureOrmSmoothProtocol() {
  if (ready || typeof window === 'undefined') return
  ready = true
  maplibregl.addProtocol('smoothorm', async (params, abortController) => {
    const tile = parseSmoothTile(params.url)
    if (!tile) return { data: emptyTile().buffer }
    const response = await fetch(tile.upstream, {
      signal: abortController.signal,
      headers: { Accept: 'application/x-protobuf' },
    })
    if (!response.ok || response.status === 204) return { data: emptyTile().buffer }
    const raw = await response.arrayBuffer()
    if (raw.byteLength === 0) return { data: emptyTile().buffer }
    try {
      const smoothed = filletTile(raw, tile.z, tile.x, tile.y)
      return { data: smoothed.buffer.slice(smoothed.byteOffset, smoothed.byteOffset + smoothed.byteLength) }
    } catch {
      return { data: raw }
    }
  })
}
