/** How a route is shown: the colour of each stretch, and its length and time in words. */

export const ELECTRIFIED_COLOUR = '#2563eb'
export const NOT_ELECTRIFIED_COLOUR = '#ea580c'
export const UNKNOWN_COLOUR = '#6b7280'
/** A route not coloured by electrification. */
export const PLAIN_COLOUR = '#e11d48'

/** The colour of a stretch from its `electrified` detail: third rail and overhead alike are electrified. */
export function electrifiedColour(value: unknown): string {
  if (value === 'no') return NOT_ELECTRIFIED_COLOUR
  if (typeof value === 'string' && value !== 'unknown') return ELECTRIFIED_COLOUR
  return UNKNOWN_COLOUR
}

export function formatKm(metres: number): string {
  return `${(metres / 1000).toFixed(metres < 10_000 ? 2 : 1)} km`
}

export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min` : `${minutes} min`
}

/** The average speed of a line, or null when its time is not known. */
export function averageKph(distanceM: number, durationS: number): number | null {
  return durationS > 0 ? Math.round(distanceM / 1000 / (durationS / 3600)) : null
}
