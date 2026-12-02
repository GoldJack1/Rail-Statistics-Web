import type { Metadata } from 'next'

import TestMapClient from './TestMapClient'

export const metadata: Metadata = {
  title: 'Test-Map',
  description: 'Try the Rail Statistics router, built from OpenStreetMap rail data.',
  robots: { index: false, follow: false },
}

/** Leaflet needs browser APIs, so this is not prerendered. */
export const dynamic = 'force-dynamic'

export default function TestMapPage() {
  return <TestMapClient />
}
