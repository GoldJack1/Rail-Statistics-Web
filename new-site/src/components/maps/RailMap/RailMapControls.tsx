'use client'

import { TRACKS_BASEMAP_GROUPS } from '@/utils/tracksDarkStyle'
import { EARLIEST_YEAR, PRESENT_YEAR } from './railOverlays'
import type { RailMapSettings } from './types'

interface RailMapControlsProps {
  settings: RailMapSettings
  onChange: (patch: Partial<RailMapSettings>) => void
}

const TIMES = [
  ['present', 'Present'],
  ['all', 'All time'],
  ['year', 'Year'],
] as const

/**
 * The viewer's choices for a `RailMap`: the map style from the maps page's presets, the railway overlay, whether to
 * show only lines in use, and the time. Put it in a side panel. The page keeps the settings and gives them to the map.
 */
export default function RailMapControls({ settings, onChange }: RailMapControlsProps) {
  const { basemap, showRailwayMap, operationalOnly, history } = settings
  return (
    <div className="rail-map-controls">
      {TRACKS_BASEMAP_GROUPS.map((group) => (
        <div key={group.title} className="rail-map-styles" role="radiogroup" aria-label={`${group.title} map styles`}>
          {group.styles.map((style) => (
            <button
              key={style.id}
              type="button"
              role="radio"
              aria-checked={basemap === style.id}
              className={basemap === style.id ? 'rail-map-style rail-map-style--on' : 'rail-map-style'}
              onClick={() => onChange({ basemap: style.id })}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="rail-map-style__swatch" src={`/map-styles/${style.id}.jpg`} alt="" />
              {style.label}
            </button>
          ))}
        </div>
      ))}

      <label className="rail-map-check">
        <input type="checkbox" checked={showRailwayMap} onChange={(e) => onChange({ showRailwayMap: e.target.checked })} />
        OpenRailwayMap overlay
      </label>
      <label className="rail-map-check">
        <input
          type="checkbox"
          checked={operationalOnly}
          disabled={!showRailwayMap}
          onChange={(e) => onChange({ operationalOnly: e.target.checked })}
        />
        Operational lines only (as of {PRESENT_YEAR})
      </label>

      <div className="rail-map-times" role="radiogroup" aria-label="Time shown">
        {TIMES.map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={history.mode === mode}
            className={history.mode === mode ? 'rail-map-time rail-map-time--on' : 'rail-map-time'}
            onClick={() => onChange({ history: mode === 'year' ? { mode, year: history.mode === 'year' ? history.year : 1900 } : { mode } })}
          >
            {label}
          </button>
        ))}
      </div>
      {history.mode === 'year' && (
        <label className="rail-map-year">
          Lines open in {history.year}
          <input
            type="range"
            min={EARLIEST_YEAR}
            max={PRESENT_YEAR}
            step={1}
            value={history.year}
            onChange={(e) => onChange({ history: { mode: 'year', year: Number(e.target.value) } })}
          />
        </label>
      )}
      <p className="rail-map-hint">Historic lines are from OpenHistoricalMap. Dashed lines are disused, abandoned or razed.</p>
    </div>
  )
}
