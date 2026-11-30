'use client'

import { useCallback, useState } from 'react'
import { fetchDarwin } from '@/utils/darwinReadyFetch'
import { adminIdToken } from '@/utils/adminIdToken'

export type LatLng = [number, number]

export type JunctionProposal = {
  id: number
  lat: number
  lng: number
  switches: number
  degree: number
  checked: boolean
  /** A marker already within about 60 m. */
  existing?: { id: string; name: string; kind: string; metres: number }
}

/**
 * Admin: draw an area on the map and ask the query server where lines split or
 * join inside it. The proposals are reviewed and then saved as hand-placed
 * junction markers in one batch.
 */
export function useJunctionDetect(onSaved: () => void) {
  const [drawing, setDrawing] = useState(false)
  const [vertices, setVertices] = useState<LatLng[]>([])
  const [proposals, setProposals] = useState<JunctionProposal[]>([])
  const [detecting, setDetecting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [reviewed, setReviewed] = useState(false)

  const start = useCallback(() => {
    setDrawing(true)
    setVertices([])
    setProposals([])
    setReviewed(false)
    setMessage('')
  }, [])

  const cancel = useCallback(() => {
    setDrawing(false)
    setVertices([])
    setProposals([])
    setReviewed(false)
    setMessage('')
  }, [])

  const addVertex = useCallback((lat: number, lng: number) => {
    setVertices((list) => (list.length >= 60 ? list : [...list, [lat, lng]]))
  }, [])

  const undoVertex = useCallback(() => setVertices((list) => list.slice(0, -1)), [])

  const detect = useCallback(async (polygon: LatLng[]) => {
    if (polygon.length < 3) {
      setMessage('Click at least three points to outline an area.')
      return
    }
    setDrawing(false)
    setDetecting(true)
    setMessage('')
    try {
      const token = await adminIdToken()
      const response = await fetch('/api/darwin/admin/markers/detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ polygon }),
      })
      const body = (await response.json().catch(() => null)) as {
        junctions?: Array<Omit<JunctionProposal, 'id' | 'checked'>>
        message?: string
        error?: string
      } | null
      if (!response.ok) {
        setMessage(body?.message || body?.error || `Detection failed (${response.status}).`)
        setVertices([])
        return
      }
      const found = (body?.junctions ?? []).map((junction, index) => ({
        ...junction,
        id: index + 1,
        checked: !junction.existing,
      }))
      setProposals(found)
      setReviewed(true)
      setMessage(found.length ? '' : 'No junctions found in that area.')
    } catch {
      setMessage('Detection failed. Check your connection and try again.')
    } finally {
      setDetecting(false)
    }
  }, [])

  const toggle = useCallback((id: number) => {
    setProposals((list) => list.map((item) => (item.id === id ? { ...item, checked: !item.checked } : item)))
  }, [])

  const setAll = useCallback((checked: boolean) => {
    setProposals((list) => list.map((item) => ({ ...item, checked })))
  }, [])

  const saveChecked = useCallback(async (namePrefix: string) => {
    const chosen = proposals.filter((item) => item.checked)
    if (!chosen.length) return
    setSaving(true)
    setMessage('')
    try {
      const token = await adminIdToken()
      const prefix = namePrefix.trim()
      const response = await fetch('/api/darwin/admin/markers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          points: chosen.map((item, index) => ({
            custom: true,
            kind: 'junction',
            lat: item.lat,
            lng: item.lng,
            name: prefix ? `${prefix} ${index + 1}` : '',
          })),
        }),
      })
      const body = (await response.json().catch(() => null)) as { saved?: number; mirrored?: number; message?: string; error?: string } | null
      if (!response.ok) {
        setMessage(body?.message || body?.error || `Save failed (${response.status}).`)
        return
      }
      setProposals([])
      setVertices([])
      setReviewed(false)
      setMessage(`Saved ${body?.saved ?? chosen.length} junctions${body?.mirrored ? ' to dev and live' : ''}.`)
      onSaved()
    } catch {
      setMessage('Save failed. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }, [proposals, onSaved])

  return { drawing, vertices, proposals, detecting, saving, message, reviewed, start, cancel, addVertex, undoVertex, detect, toggle, setAll, saveChecked }
}
