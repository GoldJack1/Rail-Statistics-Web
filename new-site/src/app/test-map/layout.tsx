import StationsDataBoundary from '@/contexts/StationsDataBoundary'

/** Loads the station list the From and To search reads. */
export default function TestMapLayout({ children }: { children: React.ReactNode }) {
  return <StationsDataBoundary>{children}</StationsDataBoundary>
}
