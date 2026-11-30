import { describe, expect, it } from 'vitest'
import { canonicalTracksBasemap, tracksBasemapCredit, tracksMapStyle, TRACKS_ADMIN_BASEMAP_GROUP, TRACKS_BASEMAP_GROUPS } from './tracksDarkStyle'

describe('google satellite basemap', () => {
  it('is an admin-only choice, not one of the public groups', () => {
    const publicIds = TRACKS_BASEMAP_GROUPS.flatMap((group) => group.styles.map((style) => style.id))
    expect(publicIds).not.toContain('google')
    expect(TRACKS_ADMIN_BASEMAP_GROUP.styles.map((style) => style.id)).toEqual(['google'])
  })

  it('reads its tiles from our server, never from Google directly or with a key in the page', () => {
    const style = tracksMapStyle('google', true)
    const source = style.sources.google as { tiles?: string[] }
    expect(source.tiles?.[0]).toContain('/api/google-satellite/{z}/{x}/{y}')
    expect(JSON.stringify(style)).not.toMatch(/key=|tile\.googleapis\.com/)
  })

  it('is credited to Google', () => {
    expect(tracksBasemapCredit('google')).toBe('Imagery © Google')
    expect(canonicalTracksBasemap('google')).toBe('google')
  })
})
