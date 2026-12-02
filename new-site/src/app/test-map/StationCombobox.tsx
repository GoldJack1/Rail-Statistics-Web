'use client'

import { useDeferredValue, useId, useMemo, useState, type Ref } from 'react'

import type { Station } from '@/types'
import { searchStations, type StationHit } from '@/utils/stationLookup'
import { useJunctionSearch } from './useJunctionSearch'

interface StationComboboxProps {
  label: string
  placeholder: string
  stations: Station[]
  stationsLoading: boolean
  /** What the chosen point is called. Shown when nothing is being typed. */
  committedLabel: string
  /** The field cannot be used yet, for example an end before a start. */
  disabled?: boolean
  /** Junctions are offered as well as stations. For a via. */
  junctions?: boolean
  onSelect: (hit: StationHit) => void
  inputRef?: Ref<HTMLInputElement>
}

/** Suggestions from our stations, and how many when junctions share the list. */
const STATION_LIMIT = 8
const STATIONS_WITH_JUNCTIONS = 5

export default function StationCombobox({
  label,
  placeholder,
  stations,
  stationsLoading,
  committedLabel,
  disabled = false,
  junctions = false,
  onSelect,
  inputRef,
}: StationComboboxProps) {
  const id = useId()
  const listId = `${id}-list`
  // null while the field shows the chosen point; text once the person starts typing.
  const [draft, setDraft] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  const typed = draft ?? ''
  const deferredTyped = useDeferredValue(typed)
  const stationHits = useMemo(
    () => searchStations(stations, deferredTyped, junctions ? STATIONS_WITH_JUNCTIONS : STATION_LIMIT),
    [stations, deferredTyped, junctions],
  )
  const junctionHits = useJunctionSearch(deferredTyped, junctions)
  const hits = useMemo(() => (junctions ? [...stationHits, ...junctionHits] : stationHits), [junctions, stationHits, junctionHits])
  const showList = open && typed.trim().length > 0
  const activeId = showList && hits[active] ? `${id}-opt-${active}` : undefined

  const choose = (hit: StationHit) => {
    setDraft(null)
    setOpen(false)
    setActive(0)
    onSelect(hit)
  }

  return (
    <div className="test-map-combobox">
      <label htmlFor={`${id}-input`}>{label}</label>
      <input
        id={`${id}-input`}
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        disabled={disabled}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder={placeholder}
        value={draft ?? committedLabel}
        onFocus={(event) => {
          setOpen(true)
          event.currentTarget.select()
        }}
        onChange={(event) => {
          setDraft(event.target.value)
          setOpen(true)
          setActive(0)
        }}
        onBlur={() => {
          setOpen(false)
          setDraft(null)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && hits.length) {
            event.preventDefault()
            setOpen(true)
            setActive((a) => (a + 1) % hits.length)
          } else if (event.key === 'ArrowUp' && hits.length) {
            event.preventDefault()
            setActive((a) => (a - 1 + hits.length) % hits.length)
          } else if (event.key === 'Enter' && showList && hits[active]) {
            event.preventDefault()
            choose(hits[active])
          } else if (event.key === 'Escape') {
            setOpen(false)
            setDraft(null)
          }
        }}
      />
      {showList && (
        <ul id={listId} role="listbox" aria-label={`${label} suggestions`} className="test-map-combobox__list">
          {hits.map((hit, index) => (
            <li
              key={`${hit.id}-${hit.crs}`}
              id={`${id}-opt-${index}`}
              role="option"
              aria-selected={index === active}
              className={index === active ? 'is-active' : undefined}
              // Keep focus in the field, so blur does not close the list before the click lands.
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(hit)}
            >
              <span className="test-map-combobox__name">{hit.name}</span>
              {hit.detail && <span className="test-map-combobox__detail">{hit.detail}</span>}
            </li>
          ))}
          {hits.length === 0 && (
            <li role="presentation" className="test-map-combobox__empty">
              {stations.length === 0
                ? stationsLoading
                  ? 'Loading stations…'
                  : 'Stations have not loaded yet'
                : 'No station found'}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
