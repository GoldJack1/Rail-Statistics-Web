'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchDarwin } from '@/utils/darwinReadyFetch'
import { adminIdToken } from '@/utils/adminIdToken'

const WITHIN_M = 500

/** 0, 1, 2 … 10, then 10A, then letters: platform numbers in natural order, not text order. */
export function comparePlatformRefs(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

export type EditorPlatform = { ref: string; lat: number; lng: number; changed: boolean; /** The number it had when loaded, if renamed. */ was?: string }
export type PlatformEditorStation = { name: string; latitude: number; longitude: number }

function pointOf(value: unknown): { lat: number; lng: number } | null {
  const raw = value as { lat?: number; lng?: number; stand?: unknown } | null
  if (!raw) return null
  const stand = raw.stand
  if (Array.isArray(stand) && Number.isFinite(stand[0]) && Number.isFinite(stand[1])) {
    return { lat: Number(stand[0]), lng: Number(stand[1]) }
  }
  if (stand && typeof stand === 'object') {
    const at = stand as { lat?: number; lng?: number }
    if (Number.isFinite(at.lat) && Number.isFinite(at.lng)) return { lat: Number(at.lat), lng: Number(at.lng) }
  }
  return Number.isFinite(raw.lat) && Number.isFinite(raw.lng) ? { lat: Number(raw.lat), lng: Number(raw.lng) } : null
}

/**
 * Platforms at one station for the admin editor: loads every platform from the
 * query service, tracks the ones moved or added, and saves them to
 * platform-fixes.json on the query server.
 */
export function useStationPlatformEditor(station: PlatformEditorStation | null) {
  const [platforms, setPlatforms] = useState<EditorPlatform[]>([])
  const [loadedKey, setLoadedKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  const lat = station?.latitude
  const lng = station?.longitude

  useEffect(() => {
    if (lat == null || lng == null) return
    const controller = new AbortController()
    const key = `${lat},${lng}`
    void (async () => {
      try {
        const at = `st~${lat}~${lng}~*`
        const response = await fetchDarwin(
          `/api/darwin/platforms?at=${encodeURIComponent(at)}&fresh=${Date.now()}`,
          { signal: controller.signal, cache: 'no-store' },
        )
        const body = (await response.json()) as { coords?: Record<string, unknown> }
        const found: EditorPlatform[] = []
        for (const [key, value] of Object.entries(body.coords ?? {})) {
          if (!key.startsWith('st~')) continue
          const point = pointOf(value)
          if (point) found.push({ ref: key.slice(3), ...point, changed: false })
        }
        setPlatforms(found)
        setMessage(found.length ? '' : 'No platforms are mapped here yet. Add one below.')
      } catch {
        if (!controller.signal.aborted) setMessage('Could not load the platforms for this station.')
      } finally {
        if (!controller.signal.aborted) setLoadedKey(key)
      }
    })()
    return () => controller.abort()
  }, [lat, lng])

  const movePlatform = useCallback((ref: string, at: { lat: number; lng: number }) => {
    setPlatforms((list) => list.map((item) => (item.ref === ref ? { ...item, ...at, changed: true } : item)))
    setMessage('')
  }, [])

  /** Rename a platform. The old number is dropped at this station when it saves. */
  const renamePlatform = useCallback((from: string, raw: string) => {
    const ref = raw.trim().toUpperCase().replace(/^PLATFORM\s+/, '')
    if (!ref || ref.length > 6 || ref === from) return false
    let renamed = true
    setPlatforms((list) => {
      if (list.some((item) => item.ref === ref)) {
        renamed = false
        return list
      }
      return list.map((item) => (item.ref === from ? { ...item, ref, was: item.was ?? from, changed: true } : item))
    })
    setMessage(renamed ? '' : `Platform ${ref} already exists.`)
    return renamed
  }, [])

  const addPlatform = useCallback((raw: string) => {
    const ref = raw.trim().toUpperCase().replace(/^PLATFORM\s+/, '')
    if (!ref || ref.length > 6 || lat == null || lng == null) return false
    let added = true
    setPlatforms((list) => {
      if (list.some((item) => item.ref === ref)) {
        added = false
        return list
      }
      return [...list, { ref, lat: lat + 0.00008, lng, changed: true }]
    })
    setMessage(added ? '' : `Platform ${ref} is already on the map. Drag it instead.`)
    return added
  }, [lat, lng])

  const save = useCallback(async () => {
    const stands = platforms.filter((item) => item.changed)
    if (!stands.length || lat == null || lng == null) return
    setSaving(true)
    setMessage('')
    try {
      const token = await adminIdToken()
      const response = await fetch('/api/darwin/admin/platform-fixes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          near: [lat, lng],
          withinM: WITHIN_M,
          stands: stands.map(({ ref, lat: pLat, lng: pLng, was }) => ({ ref, lat: pLat, lng: pLng, ...(was ? { was } : {}) })),
        }),
      })
      const body = (await response.json().catch(() => null)) as { saved?: number; mirrored?: number; message?: string; error?: string } | null
      if (!response.ok) {
        setMessage(body?.message || body?.error || `Save failed (${response.status}).`)
        return
      }
      setPlatforms((list) => list.map((item) => ({ ...item, changed: false, was: undefined })))
      setMessage(`Saved ${body?.saved ?? stands.length} platform${stands.length === 1 ? '' : 's'}${body?.mirrored ? ' to dev and live' : ''}. Service maps pick it up within the hour.`)
    } catch {
      setMessage('Save failed. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }, [platforms, lat, lng])

  const open = lat != null && lng != null
  // Always in order, however they were added or renamed.
  const ordered = useMemo(() => [...platforms].sort((a, b) => comparePlatformRefs(a.ref, b.ref)), [platforms])
  return { platforms: open ? ordered : [], loading: open && loadedKey !== `${lat},${lng}`, saving, message: open ? message : '', movePlatform, renamePlatform, addPlatform, save }
}
