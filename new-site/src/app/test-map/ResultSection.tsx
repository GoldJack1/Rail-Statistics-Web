'use client'

import { useMemo } from 'react'

import { summariseElectrification } from '@/utils/railRoute'
import { averageKph, ELECTRIFIED_COLOUR, formatDuration, formatKm, NOT_ELECTRIFIED_COLOUR } from './routeDisplay'
import type { RouteRequestState } from './useRouteRequest'

interface ResultSectionProps extends Pick<RouteRequestState, 'route' | 'loading' | 'error'> {
  stopCount: number
}

/** The line RSRailRouter drew: its length and time, how much is electrified, and the request that made it. */
export default function ResultSection({ route, loading, error, stopCount }: ResultSectionProps) {
  const electrification = useMemo(
    () => (route ? summariseElectrification(route.coordinates, route.details.electrified) : null),
    [route],
  )
  const average = route ? averageKph(route.distanceM, route.durationS) : null

  return (
    <section className="test-map-section" aria-labelledby="tm-result" aria-live="polite">
      <h2 id="tm-result">Result</h2>
      {stopCount < 2 && <p className="test-map-hint">Add at least two stops.</p>}
      {loading && <p className="test-map-hint">Routing…</p>}
      {error && <p className="test-map-error">{error}</p>}
      {route && stopCount >= 2 && (
        <dl className={`test-map-stats${loading ? ' test-map-stats--stale' : ''}`}>
          <div>
            <dt>Distance</dt>
            <dd>{formatKm(route.distanceM)}</dd>
          </div>
          <div>
            <dt>Time</dt>
            <dd>{formatDuration(route.durationS)}</dd>
          </div>
          <div>
            <dt>Average</dt>
            <dd>{average === null ? '—' : `${average} km/h`}</dd>
          </div>
          <div>
            <dt>Router</dt>
            <dd>{route.tookMs ?? '—'} ms</dd>
          </div>
          {electrification && (
            <>
              <div>
                <dt>
                  <span className="test-map-swatch" style={{ background: ELECTRIFIED_COLOUR }} />
                  Electrified
                </dt>
                <dd>{formatKm(electrification.electrifiedM)}</dd>
              </div>
              <div>
                <dt>
                  <span className="test-map-swatch" style={{ background: NOT_ELECTRIFIED_COLOUR }} />
                  Not electrified
                </dt>
                <dd>{formatKm(electrification.nonElectrifiedM)}</dd>
              </div>
            </>
          )}
        </dl>
      )}
      {route && (
        <details className="test-map-request">
          <summary>Request sent to RSRailRouter</summary>
          <pre>{JSON.stringify(route.request, null, 2)}</pre>
          <p className="test-map-hint">
            Round trip through this site: {route.roundTripMs} ms. {route.attribution}
          </p>
        </details>
      )}
    </section>
  )
}
