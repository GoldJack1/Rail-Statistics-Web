'use client'

import { useRef, useState } from 'react'

import type { Station } from '@/types'
import { MAX_POINTS } from '@/utils/railRoute'
import StopField from './StopField'
import type { Stop } from './stops'
import type { StopActions } from './useStops'

interface RouteSectionProps {
  stops: Stop[]
  stations: Station[]
  stationsLoading: boolean
  actions: StopActions
}

/**
 * The route as fields: a start, any number of vias, and an end. A via is added once there is a start and an
 * end, and goes just before the end. Every field searches our own stations and offers the platforms we have
 * mapped at the station. A via can also be a junction, from the location catalog.
 */
export default function RouteSection({ stops, stations, stationsLoading, actions }: RouteSectionProps) {
  const toInputRef = useRef<HTMLInputElement | null>(null)
  // Via fields waiting for a station. A via is a stop only once a station is chosen.
  const [emptyVias, setEmptyVias] = useState(0)

  const count = stops.length
  const from = stops[0]
  const to = count >= 2 ? stops[count - 1] : undefined
  const vias = count >= 3 ? stops.slice(1, -1) : []
  const canAddVia = count >= 2 && count + emptyVias < MAX_POINTS

  const stationProps = { stations, stationsLoading }

  return (
    <section className="test-map-section" aria-labelledby="tm-route">
      <h2 id="tm-route">Route</h2>

      <StopField
        label="From"
        stop={from}
        {...stationProps}
        onChooseStation={(hit) => {
          actions.chooseStation(0, hit)
          // The end can be typed as soon as it is enabled.
          if (count < 2) setTimeout(() => toInputRef.current?.focus(), 0)
        }}
        onChoosePlatform={(platform) => from && actions.choosePlatform(from.id, platform)}
        onToggleMode={() => from && actions.toggleMode(from.id)}
        onRemove={from ? () => actions.remove(from.id) : undefined}
      />

      {vias.map((via, i) => (
        <StopField
          key={via.id}
          label={`Via ${i + 1}`}
          allowJunctions
          stop={via}
          {...stationProps}
          onChooseStation={(hit) => actions.chooseStation(i + 1, hit)}
          onChoosePlatform={(platform) => actions.choosePlatform(via.id, platform)}
          onToggleMode={() => actions.toggleMode(via.id)}
          onRemove={() => actions.remove(via.id)}
          onMove={(delta) => actions.move(via.id, delta)}
          canMoveUp={i > 0}
          canMoveDown={i < vias.length - 1}
        />
      ))}

      {Array.from({ length: count >= 2 ? emptyVias : 0 }, (_, k) => (
        <StopField
          key={`empty-via-${k}`}
          label={`Via ${vias.length + k + 1}`}
          allowJunctions
          {...stationProps}
          onChooseStation={(hit) => {
            actions.addVia(hit)
            setEmptyVias((n) => Math.max(0, n - 1))
          }}
          onRemove={() => setEmptyVias((n) => Math.max(0, n - 1))}
        />
      ))}

      <StopField
        label="To"
        stop={to}
        disabled={count === 0}
        {...stationProps}
        inputRef={toInputRef}
        onChooseStation={(hit) => actions.chooseStation(count >= 2 ? count - 1 : 1, hit)}
        onChoosePlatform={(platform) => to && actions.choosePlatform(to.id, platform)}
        onToggleMode={() => to && actions.toggleMode(to.id)}
        onRemove={to ? () => actions.remove(to.id) : undefined}
      />

      <p className="test-map-hint" aria-live="polite">
        {stations.length === 0
          ? stationsLoading
            ? 'Loading stations…'
            : 'No stations loaded.'
          : `${stations.length.toLocaleString('en-GB')} stations to search.`}
      </p>

      <div className="test-map-row">
        <button
          type="button"
          className="test-map-button"
          disabled={!canAddVia}
          title={count < 2 ? 'Choose a start and an end first' : 'Add a stop between the start and the end'}
          onClick={() => setEmptyVias((n) => n + 1)}
        >
          + Add via
        </button>
        <button type="button" className="test-map-button" onClick={actions.loadExample}>
          Example
        </button>
        <button
          type="button"
          className="test-map-button"
          disabled={count === 0}
          onClick={() => {
            actions.undo()
            if (count - 1 < 2) setEmptyVias(0)
          }}
        >
          Undo
        </button>
        <button type="button" className="test-map-button" disabled={count < 2} onClick={actions.reverse}>
          Reverse
        </button>
        <button
          type="button"
          className="test-map-button"
          disabled={count === 0 && emptyVias === 0}
          onClick={() => {
            actions.clear()
            setEmptyVias(0)
          }}
        >
          Clear
        </button>
      </div>
      <p className="test-map-hint">Or click the map to place stops. A click adds a new end, and the old end becomes a via.</p>
    </section>
  )
}
