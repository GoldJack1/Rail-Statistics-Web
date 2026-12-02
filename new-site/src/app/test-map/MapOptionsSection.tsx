'use client'

import { RailMapControls, type RailMapSettings } from '@/components/maps/RailMap'

export interface MapOptions extends RailMapSettings {
  colourByElectrification: boolean
}

interface MapOptionsSectionProps {
  options: MapOptions
  onChange: (patch: Partial<MapOptions>) => void
}

/** The shared map controls, and what this page draws on the map. */
export default function MapOptionsSection({ options, onChange }: MapOptionsSectionProps) {
  return (
    <section className="test-map-section" aria-labelledby="tm-map">
      <h2 id="tm-map">Map</h2>
      <RailMapControls settings={options} onChange={onChange} />
      <label className="test-map-check">
        <input
          type="checkbox"
          checked={options.colourByElectrification}
          onChange={(e) => onChange({ colourByElectrification: e.target.checked })}
        />
        Colour the line by electrification
      </label>
    </section>
  )
}
