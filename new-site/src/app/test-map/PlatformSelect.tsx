'use client'

import { useId } from 'react'

import type { StationPlatform } from '@/utils/stationPlatforms'
import type { PlatformsState } from './useStationPlatforms'

interface PlatformSelectProps {
  label: string
  state: PlatformsState
  /** The platform ref chosen, or '' for any platform. */
  value: string
  onChange: (platform: StationPlatform | null) => void
}

/** Pick which platform a stop is on. Shows nothing until there is a station to look at. */
export default function PlatformSelect({ label, state, value, onChange }: PlatformSelectProps) {
  const id = useId()
  if (state.status === 'idle') return null

  if (state.status === 'loading') {
    return <p className="test-map-hint test-map-platform">Loading platforms…</p>
  }
  if (state.status === 'error') {
    return <p className="test-map-hint test-map-platform">Platforms are not available right now.</p>
  }
  if (state.platforms.length === 0) {
    return <p className="test-map-hint test-map-platform">No platforms are mapped at this station.</p>
  }

  return (
    <label className="test-map-field test-map-platform" htmlFor={id}>
      <span>{label}</span>
      <select
        id={id}
        value={value}
        onChange={(event) => {
          const chosen = state.platforms.find((p) => p.ref === event.target.value)
          onChange(chosen ?? null)
        }}
      >
        <option value="">Any platform</option>
        {state.platforms.map((platform) => (
          <option key={platform.ref} value={platform.ref}>
            Platform {platform.ref}
          </option>
        ))}
      </select>
    </label>
  )
}
