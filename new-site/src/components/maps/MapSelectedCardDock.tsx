'use client'

import { useEffect, useRef, type ReactNode, type RefObject } from 'react'

const MOBILE_MAP_MEDIA = '(max-width: 639px)'

/** Keeps the selected-station overlay inside the visible map stage while the page scrolls. */
export function MapSelectedCardDock({
  stageRef,
  children,
}: {
  stageRef: RefObject<HTMLDivElement | null>
  children: ReactNode
}) {
  const dockRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const dock = dockRef.current
    const stage = stageRef.current
    if (!dock || !stage) return

    const readSpacingPx = (varName: string, fallback: number) => {
      const probe = document.createElement('div')
      probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;height:var(${varName});`
      document.body.appendChild(probe)
      const px = probe.getBoundingClientRect().height
      probe.remove()
      return px > 0 ? px : fallback
    }

    const readSafeAreaBottomPx = () => {
      const probe = document.createElement('div')
      probe.style.cssText =
        'position:absolute;visibility:hidden;pointer-events:none;height:env(safe-area-inset-bottom, 0px);'
      document.body.appendChild(probe)
      const px = probe.getBoundingClientRect().height
      probe.remove()
      return px > 0 ? px : 0
    }

    /** Visual viewport when available — accounts for mobile browser bottom chrome. */
    const readViewBox = () => {
      const vv = window.visualViewport
      if (vv) {
        return {
          top: vv.offsetTop,
          left: vv.offsetLeft,
          width: vv.width,
          height: vv.height,
          bottom: vv.offsetTop + vv.height,
        }
      }
      return {
        top: 0,
        left: 0,
        width: window.innerWidth,
        height: window.innerHeight,
        bottom: window.innerHeight,
      }
    }

    let spacingSm = readSpacingPx('--space-sm', 8)
    let spacingMd = readSpacingPx('--space-md', 12)
    let chromeInset = readSpacingPx('--stations-map-chrome-inset', 16)
    let safeAreaBottom = readSafeAreaBottomPx()
    let rafId = 0

    const update = () => {
      const rect = stage.getBoundingClientRect()
      const view = readViewBox()
      const isMobile = window.matchMedia(MOBILE_MAP_MEDIA).matches
      const spacing = isMobile ? spacingSm : spacingMd
      const layoutHeight = window.innerHeight

      const visibleTop = Math.max(rect.top, view.top)
      const visibleBottom = Math.min(rect.bottom, view.bottom)
      const visibleLeft = Math.max(rect.left, view.left)
      const visibleRight = Math.min(rect.right, view.left + view.width)
      const visibleHeight = visibleBottom - visibleTop
      const visibleWidth = visibleRight - visibleLeft

      if (visibleHeight < 48 || visibleWidth < 48) {
        dock.style.visibility = 'hidden'
        dock.style.pointerEvents = 'none'
        return
      }

      dock.style.visibility = 'visible'
      dock.style.pointerEvents = 'auto'
      // fixed `bottom` is relative to the layout viewport; lift by any browser chrome
      // below the visual viewport, plus safe-area (home indicator) on phone.
      const bottomChrome = Math.max(0, layoutHeight - view.bottom)
      const stageBottomGap = Math.max(0, layoutHeight - visibleBottom)
      const bottomPad = isMobile ? spacing + safeAreaBottom : spacing
      dock.style.bottom = `${Math.max(bottomChrome, stageBottomGap) + bottomPad}px`
      dock.style.maxHeight = ''

      if (isMobile) {
        const inset = Math.max(chromeInset, 0)
        dock.style.left = `${visibleLeft + inset}px`
        dock.style.right = `${Math.max(0, window.innerWidth - visibleRight) + inset}px`
        dock.style.width = 'auto'
        dock.style.maxWidth = 'none'
        dock.style.transform = 'none'
      } else {
        dock.style.left = 'auto'
        dock.style.right = `${Math.max(0, window.innerWidth - visibleRight) + spacing}px`
        dock.style.width = ''
        dock.style.maxWidth = ''
        dock.style.transform = 'none'
      }
    }

    const scheduleUpdate = () => {
      if (rafId !== 0) return
      rafId = window.requestAnimationFrame(() => {
        rafId = 0
        update()
      })
    }

    const onResize = () => {
      spacingSm = readSpacingPx('--space-sm', 8)
      spacingMd = readSpacingPx('--space-md', 12)
      chromeInset = readSpacingPx('--stations-map-chrome-inset', 16)
      safeAreaBottom = readSafeAreaBottomPx()
      scheduleUpdate()
    }

    update()
    window.addEventListener('scroll', scheduleUpdate, { capture: true, passive: true })
    window.addEventListener('resize', onResize)
    const vv = window.visualViewport
    vv?.addEventListener('resize', scheduleUpdate)
    vv?.addEventListener('scroll', scheduleUpdate)
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleUpdate) : null
    observer?.observe(stage)

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId)
      window.removeEventListener('scroll', scheduleUpdate, true)
      window.removeEventListener('resize', onResize)
      vv?.removeEventListener('resize', scheduleUpdate)
      vv?.removeEventListener('scroll', scheduleUpdate)
      observer?.disconnect()
    }
  }, [stageRef, children])

  return (
    <div ref={dockRef} className="stations-map-selected-dock">
      {children}
    </div>
  )
}
