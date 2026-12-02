'use client'

import { GAUGES, POWER_SYSTEM_KEYS, ROUTE_PROFILES, type RouteProfile } from '@/utils/railRoute'
import type { RouterOptions } from './routeQuery'

const PROFILE_LABELS: Record<RouteProfile, string> = {
  train: 'Train',
  tram: 'Tram',
  metro: 'Metro',
  all: 'All rail',
}

const POWER_LABELS: Record<string, string> = {
  '25kv': '25 kV AC',
  '15kv': '15 kV AC (16.7 Hz)',
  '3kv': '3 kV DC',
  '1.5kv': '1.5 kV DC',
  '750v': '750 V DC',
}

interface RouterOptionsSectionProps {
  options: RouterOptions
  onChange: (patch: Partial<RouterOptions>) => void
}

/** What RSRailRouter should route on: the kind of line, and the track filters that apply to trains. */
export default function RouterOptionsSection({ options, onChange }: RouterOptionsSectionProps) {
  const filtersApply = options.profile === 'train'
  return (
    <section className="test-map-section" aria-labelledby="tm-router">
      <h2 id="tm-router">RSRailRouter</h2>
      <label className="test-map-field">
        <span>Profile</span>
        <select value={options.profile} onChange={(e) => onChange({ profile: e.target.value as RouteProfile })}>
          {ROUTE_PROFILES.map((key) => (
            <option key={key} value={key}>
              {PROFILE_LABELS[key]}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="test-map-fieldset" disabled={!filtersApply}>
        <legend>Track filters{filtersApply ? '' : ' (train profile only)'}</legend>
        <label className="test-map-check">
          <input
            type="checkbox"
            checked={options.avoidHighspeed}
            onChange={(e) => onChange({ avoidHighspeed: e.target.checked })}
          />
          Avoid high-speed lines
        </label>
        <label className="test-map-check">
          <input
            type="checkbox"
            checked={options.electrifiedOnly}
            onChange={(e) => onChange({ electrifiedOnly: e.target.checked })}
          />
          Electrified track only
        </label>
        <label className="test-map-field">
          <span>Power system</span>
          <select value={options.power} onChange={(e) => onChange({ power: e.target.value })}>
            <option value="">Any</option>
            {POWER_SYSTEM_KEYS.map((key) => (
              <option key={key} value={key}>
                {POWER_LABELS[key] ?? key}
              </option>
            ))}
          </select>
        </label>
        <label className="test-map-field">
          <span>Gauge</span>
          <select value={options.gauge} onChange={(e) => onChange({ gauge: e.target.value })}>
            <option value="">Any</option>
            {GAUGES.map((g) => (
              <option key={g} value={g}>
                {g} mm
              </option>
            ))}
            <option value="narrow">Narrow (1067 mm or less)</option>
          </select>
        </label>
        <label className="test-map-field">
          <span>Top speed (km/h)</span>
          <input
            type="number"
            inputMode="numeric"
            min={10}
            max={400}
            placeholder="No cap"
            value={options.maxSpeed}
            onChange={(e) => onChange({ maxSpeed: e.target.value })}
          />
        </label>
      </fieldset>
    </section>
  )
}
