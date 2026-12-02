'use client'

import type { Ref } from 'react'

import type { Station } from '@/types'
import type { StationHit } from '@/utils/stationLookup'
import type { StationPlatform } from '@/utils/stationPlatforms'
import PlatformSelect from './PlatformSelect'
import StationCombobox from './StationCombobox'
import { stopName, type Stop } from './stops'
import { useStationPlatforms } from './useStationPlatforms'

interface StopFieldProps {
  /** "From", "Via 1" or "To". */
  label: string
  /** The stop in this place, or none while it is empty. */
  stop?: Stop
  /** The field cannot be used yet. */
  disabled?: boolean
  /** Junctions can be chosen as well as stations. For a via. */
  allowJunctions?: boolean
  stations: Station[]
  stationsLoading: boolean
  onChooseStation: (hit: StationHit) => void
  onChoosePlatform?: (platform: StationPlatform | null) => void
  onToggleMode?: () => void
  /** Takes the stop out of the route, or drops an empty field. */
  onRemove?: () => void
  /** Moves a via towards the start (-1) or the end (1). Left out for the start and the end. */
  onMove?: (delta: -1 | 1) => void
  canMoveUp?: boolean
  canMoveDown?: boolean
  inputRef?: Ref<HTMLInputElement>
}

/**
 * One place on the route: a station search from our own station list, the platforms we have mapped at
 * that station, and what to do with the stop. It is the same for a start, a via and an end.
 */
export default function StopField({
  label,
  stop,
  disabled,
  allowJunctions,
  stations,
  stationsLoading,
  onChooseStation,
  onChoosePlatform,
  onToggleMode,
  onRemove,
  onMove,
  canMoveUp,
  canMoveDown,
  inputRef,
}: StopFieldProps) {
  const platforms = useStationPlatforms(stop?.pin)
  const exact = stop?.mode === 'hard'

  return (
    <div className="test-map-stop">
      <StationCombobox
        label={label}
        placeholder={disabled ? 'Choose a start first' : allowJunctions ? 'Station, code or junction' : 'Station name or code'}
        stations={stations}
        stationsLoading={stationsLoading}
        committedLabel={stop ? (stop.label ?? stopName(stop)) : ''}
        disabled={disabled}
        junctions={allowJunctions}
        onSelect={onChooseStation}
        inputRef={inputRef}
      />
      {stop && onChoosePlatform && (
        <PlatformSelect
          label={`${label} platform`}
          state={platforms}
          value={stop.platform ?? ''}
          onChange={onChoosePlatform}
        />
      )}
      {(stop || onRemove) && (
        <div className="test-map-stop__tools">
          {stop && onToggleMode && (
            <button
              type="button"
              className={`test-map-chip${exact ? ' test-map-chip--on' : ''}`}
              aria-pressed={exact}
              title="An exact stop is followed straight through. A soft one may be put on any track nearly as near."
              onClick={onToggleMode}
            >
              {exact ? 'Exact' : 'Soft'}
            </button>
          )}
          {stop && onMove && (
            <>
              <button
                type="button"
                className="test-map-icon-button"
                aria-label={`Move ${label} earlier`}
                disabled={!canMoveUp}
                onClick={() => onMove(-1)}
              >
                ↑
              </button>
              <button
                type="button"
                className="test-map-icon-button"
                aria-label={`Move ${label} later`}
                disabled={!canMoveDown}
                onClick={() => onMove(1)}
              >
                ↓
              </button>
            </>
          )}
          {onRemove && (
            <button type="button" className="test-map-icon-button" aria-label={`Remove ${label}`} onClick={onRemove}>
              ×
            </button>
          )}
        </div>
      )}
    </div>
  )
}
