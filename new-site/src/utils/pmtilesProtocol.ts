import * as maplibregl from 'maplibre-gl'
import { Protocol } from 'pmtiles'

let pmtilesReady = false

/** Registers the pmtiles protocol and worker with MapLibre once, for every map on the site. */
export function ensurePmtiles() {
  if (pmtilesReady) return
  maplibregl.setWorkerUrl('/maplibre-gl-worker.js')
  const protocol = new Protocol()
  maplibregl.addProtocol('pmtiles', protocol.tile)
  pmtilesReady = true
}
