'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

const MIN = 280
const MAX = 720

function clamp(width: number): number {
  return Math.min(MAX, Math.max(MIN, Math.round(width)))
}

/**
 * A sidebar width the user drags, remembered in localStorage. `containerRef` is
 * the element the sidebar sits at the left edge of.
 */
export function useResizableSidebar(storageKey: string, fallback = 360) {
  const [width, setWidth] = useState(fallback)
  const [dragging, setDragging] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const widthRef = useRef(fallback)

  useEffect(() => {
    // After hydration, so the server and first client render agree.
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = Number(localStorage.getItem(storageKey))
        if (Number.isFinite(saved) && saved >= MIN && saved <= MAX) {
          widthRef.current = saved
          setWidth(saved)
        }
      } catch {
        /* The default width stays. */
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [storageKey])

  const apply = useCallback((next: number, save: boolean) => {
    const value = clamp(next)
    widthRef.current = value
    setWidth(value)
    if (!save) return
    try {
      localStorage.setItem(storageKey, String(value))
    } catch {
      /* The width still applies for this visit. */
    }
  }, [storageKey])

  const onPointerDown = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const container = containerRef.current
    if (!container) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
    const left = container.getBoundingClientRect().left
    const move = (e: PointerEvent) => apply(e.clientX - left, false)
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setDragging(false)
      apply(widthRef.current, true)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }, [apply])

  const onKeyDown = useCallback((event: React.KeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? 48 : 16
    if (event.key === 'ArrowLeft') apply(widthRef.current - step, true)
    else if (event.key === 'ArrowRight') apply(widthRef.current + step, true)
    else if (event.key === 'Home') apply(fallback, true)
    else return
    event.preventDefault()
  }, [apply, fallback])

  const reset = useCallback(() => apply(fallback, true), [apply, fallback])

  return { width, dragging, containerRef, onPointerDown, onKeyDown, reset, min: MIN, max: MAX }
}
