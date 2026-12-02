import type { TracksBasemap } from '@/utils/tracksDarkStyle'

/** `[lat, lng]`, the order the site uses everywhere. */
export type LatLng = [number, number]

/** The time the map shows: only now, every line there ever was, or the lines open in one year. */
export type HistoryView = { mode: 'present' } | { mode: 'all' } | { mode: 'year'; year: number }

/** What the map shows under whatever the page draws on it. The page keeps this and passes it in. */
export interface RailMapSettings {
  /** One of the style presets the maps page offers. */
  basemap: TracksBasemap
  /** The railway overlay: track drawn over the basemap. */
  showRailwayMap: boolean
  /** Only lines in use today, not disused, preserved, building or proposed ones. */
  operationalOnly: boolean
  history: HistoryView
}

export const DEFAULT_RAIL_MAP_SETTINGS: RailMapSettings = {
  basemap: 'detailed',
  showRailwayMap: true,
  operationalOnly: true,
  history: { mode: 'present' },
}

/** A line drawn on the map, such as a route. */
export interface RailMapLine {
  coordinates: LatLng[]
  colour: string
  /** The colour of a wider line under it. Leave it out for no casing. */
  casing?: string
}

/** A numbered or labelled marker. */
export interface RailMapMarker {
  id: number | string
  lat: number
  lng: number
  /** What is written in the marker. */
  label: string
  title?: string
  /** A stronger look, for a marker that is pinned down. */
  strong?: boolean
  draggable?: boolean
}

export interface RailMapHandle {
  /** Frames the coordinates. Waits for the map if it is not ready yet. */
  fitTo: (coordinates: LatLng[]) => void
}
