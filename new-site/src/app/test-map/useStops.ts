'use client'

import { useMemo, useRef, useState } from 'react'

import type { StationHit } from '@/utils/stationLookup'
import type { StationPlatform } from '@/utils/stationPlatforms'
import {
  appendStop,
  insertViaStop,
  mapStop,
  moveVia,
  placeStop,
  removeStop,
  stationStop,
  stopAtStation,
  stopMoved,
  stopOnPlatform,
  stopWithMode,
  updateStop,
  type Stop,
} from './stops'

/** Leeds, Harrogate and York, at their station pins. */
const EXAMPLE_STATIONS = [
  { name: 'Leeds', lat: 53.795984, lng: -1.547304 },
  { name: 'Harrogate', lat: 53.99321, lng: -1.536974 },
  { name: 'York', lat: 53.9578, lng: -1.093 },
]

export interface StopActions {
  /** Puts a station at a place in the list: on the stop there, or on the end when the list is not that long. */
  chooseStation: (index: number, hit: StationHit) => void
  /** Adds a station as a via, just before the end. */
  addVia: (hit: StationHit) => void
  /** Adds a stop placed by hand, as the new end. The old end becomes a via. */
  addFromMap: (lat: number, lng: number) => void
  choosePlatform: (id: number, platform: StationPlatform | null) => void
  toggleMode: (id: number) => void
  dragTo: (id: number, lat: number, lng: number) => void
  move: (id: number, delta: -1 | 1) => void
  remove: (id: number) => void
  undo: () => void
  reverse: () => void
  clear: () => void
  loadExample: () => void
}

/**
 * The stop list of a route, and the ways to change it. `fitSignal` goes up when the stops were changed by
 * choice (a station, a platform, the example) rather than by a drag, so the map knows to frame the new line.
 */
export function useStops(): { stops: Stop[]; fitSignal: number; actions: StopActions } {
  const [stops, setStops] = useState<Stop[]>([])
  const [fitSignal, setFitSignal] = useState(0)
  const nextId = useRef(1)

  const actions = useMemo<StopActions>(() => {
    const newId = () => nextId.current++
    const chosen = () => setFitSignal((n) => n + 1)
    return {
      chooseStation: (index, hit) => {
        const stop = stationStop(newId(), hit)
        setStops((prev) => placeStop(prev, index, stop))
        chosen()
      },
      addVia: (hit) => {
        const stop = stationStop(newId(), hit)
        setStops((prev) => insertViaStop(prev, stop))
        chosen()
      },
      addFromMap: (lat, lng) => {
        const stop = mapStop(newId(), lat, lng)
        setStops((prev) => appendStop(prev, stop))
      },
      choosePlatform: (id, platform) => {
        setStops((prev) => updateStop(prev, id, (stop) => (platform ? stopOnPlatform(stop, platform) : stopAtStation(stop))))
        chosen()
      },
      toggleMode: (id) =>
        setStops((prev) => updateStop(prev, id, (stop) => stopWithMode(stop, stop.mode === 'hard' ? 'soft' : 'hard'))),
      dragTo: (id, lat, lng) => setStops((prev) => updateStop(prev, id, (stop) => stopMoved(stop, lat, lng))),
      move: (id, delta) => setStops((prev) => moveVia(prev, id, delta)),
      remove: (id) => setStops((prev) => removeStop(prev, id)),
      undo: () => setStops((prev) => prev.slice(0, -1)),
      reverse: () => setStops((prev) => [...prev].reverse()),
      clear: () => setStops([]),
      loadExample: () => {
        setStops(EXAMPLE_STATIONS.map((station) => stationStop(newId(), station)))
        chosen()
      },
    }
  }, [])

  return { stops, fitSignal, actions }
}
