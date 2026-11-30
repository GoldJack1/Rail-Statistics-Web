import { describe, expect, it } from 'vitest'
import { nominatimInBritain, nominatimSearchUrl } from '../app/api/nominatim-station/route'
import { tracksDarkStyle, tracksFlavor, tracksMapStyle } from './tracksDarkStyle'
import { JOERD_TERRAIN_CREDIT, TRACKS_RELIEF } from './tracksCredits'

describe('tracks dark style', () => {
  it('uses the dark land, water, and rose is not a basemap colour', () => {
    const flavor = tracksFlavor()
    expect(flavor.background).toBe('#111920')
    expect(flavor.earth).toBe('#2c2925')
    expect(flavor.water).toBe('#111920')
    expect(flavor.railway).toBe('#6b655c')
    expect(flavor.city_label).toBe('#d6cfc3')
    const style = tracksDarkStyle()
    expect(style.sprite).toContain('/dark')
    expect(style.sources.protomaps).toMatchObject({ type: 'vector' })
    const rail = style.layers?.find((layer) => layer.id === 'roads_rail')
    expect(rail && 'paint' in rail && rail.paint).toMatchObject({
      'line-color': '#6b655c',
      'line-opacity': 0.5,
    })
    const light = tracksMapStyle('light')
    expect(light.sprite).toContain('/light')
    expect(light.layers?.some((layer) => layer.id === 'roads_rail')).toBe(true)
    const satellite = tracksMapStyle('satellite')
    expect(satellite.sources.satellite).toMatchObject({ type: 'raster' })
    expect(satellite.layers?.some((layer) => layer.id === 'satellite')).toBe(true)
    const clean = tracksMapStyle('clean')
    expect(clean.layers?.some((layer) => layer.id === 'roads_rail')).toBe(false)
    expect(clean.layers?.some((layer) => layer.id === 'earth')).toBe(true)
    const atlas = tracksMapStyle('atlas')
    expect(atlas.sources.terrain).toMatchObject({ type: 'raster-dem' })
    expect(atlas.layers?.some((layer) => layer.id === 'tracks-relief')).toBe(true)
    const lms = tracksMapStyle('lms')
    const earth = lms.layers?.find((layer) => layer.id === 'earth')
    expect(earth && 'paint' in earth && earth.paint).toMatchObject({ 'fill-color': '#e3c98f' })
    const night = tracksMapStyle('night')
    expect(night.sources.night).toMatchObject({ type: 'raster' })
    const live = tracksMapStyle('live')
    expect(String((live.sources.live as { tiles?: string[] }).tiles?.[0])).toContain('MODIS_Terra')
    const railway = tracksMapStyle('railway')
    // No OpenRailwayMap source at all: the rail and the Supertram are our own geometry.
    expect(Object.keys(railway.sources).some((id) => id.startsWith('orm-'))).toBe(false)
    // The ordinary track is our own geometry now. Only the Supertram still comes from OpenRailwayMap.
    expect(railway.layers?.some((layer) => layer.id === 'orm-tracks' || layer.id === 'orm-tracks-low')).toBe(false)
    expect(railway.layers?.some((layer) => layer.id.startsWith('orm-'))).toBe(false)
    expect(railway.sources['orm-low']).toBeUndefined()
    expect(railway.layers?.some((layer) => layer.id === 'earth')).toBe(true)
    const darkRails = tracksMapStyle('dark', true)
    expect(darkRails.layers?.some((layer) => layer.id === 'orm-tracks')).toBe(false)
    expect(darkRails.layers?.some((layer) => layer.id.startsWith('orm-'))).toBe(false)
    expect(tracksMapStyle('detailed').layers?.some((layer) => layer.id === 'orm-tracks')).toBe(false)
  })
})

describe('tracks credits', () => {
  it('keeps relief off and holds the Joerd credit for later', () => {
    expect(TRACKS_RELIEF).toBe(false)
    expect(JOERD_TERRAIN_CREDIT).toContain('EU-DEM')
    expect(JOERD_TERRAIN_CREDIT).toContain('Geological Survey')
  })
})

describe('nominatim station lookup', () => {
  it('asks Nominatim for one British railway station', () => {
    const url = new URL(nominatimSearchUrl('York'))
    expect(url.hostname).toBe('nominatim.openstreetmap.org')
    expect(url.searchParams.get('countrycodes')).toBe('gb')
    expect(url.searchParams.get('limit')).toBe('1')
    expect(nominatimInBritain(53.96, -1.09)).toBe(true)
    expect(nominatimInBritain(48.8, 2.3)).toBe(false)
  })
})
