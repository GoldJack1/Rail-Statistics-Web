'use client'

import type { Ref } from 'react'
import { useImperativeHandle } from 'react'
import 'maplibre-gl/dist/maplibre-gl.css'

import { useRailMap, type RailMapEvents } from './useRailMap'
import type { RailMapHandle, RailMapLine, RailMapMarker, RailMapSettings } from './types'
import './RailMap.css'

export interface RailMapProps extends RailMapEvents {
  /** The style, overlay and time. See `RailMapControls` to let the viewer change them. */
  settings: RailMapSettings
  /** Lines drawn over the railway, such as a route. */
  lines?: RailMapLine[]
  markers?: RailMapMarker[]
  /** Gives the page `fitTo`, to frame what it has drawn. */
  handle?: Ref<RailMapHandle>
  className?: string
}

const NONE: never[] = []

/**
 * The Rail Statistics map: the maps page's style presets as the basemap, the OpenRailwayMap lines in use (or
 * all of them, or those of a past year) over it, and whatever lines and markers the page gives it. It fills its
 * parent, which must have a size.
 */
export default function RailMap({ settings, lines = NONE, markers = NONE, handle, className, ...events }: RailMapProps) {
  const { containerRef, mapReady, fitTo } = useRailMap({ settings, lines, markers, ...events })
  useImperativeHandle(handle, () => ({ fitTo }))

  return (
    <div className={className ? `rail-map ${className}` : 'rail-map'}>
      <div ref={containerRef} className="rail-map__canvas" role="application" aria-label="Map" />
      {!mapReady && (
        <div className="rail-map__loading" aria-busy="true">
          Loading map…
        </div>
      )}
    </div>
  )
}
