'use client'

import React from 'react'

type DataLicenceAttributionProps = {
  className?: string
}

/**
 * Data credits for the train times pages.
 *
 * - Darwin and HSP come from Rail Delivery Group through the Rail Data Marketplace under its
 *   Data Sharing Agreement (credit the publisher, no endorsement, accuracy notice). They are NOT OGL.
 * - PTAC and the Network Rail feeds are Network Rail data under the Open Government Licence v3.0,
 *   which needs the attribution sentence below.
 *
 * Keep the iOS and Android copies in step (Darwin views / strings.xml `darwin_data_attribution`).
 */
const DataLicenceAttribution: React.FC<DataLicenceAttributionProps> = ({ className }) => (
  <span className={className}>
    Live train data: Darwin and Historical Service Performance, supplied by Rail Delivery Group via the Rail Data
    Marketplace. Signalling actuals: Network Rail TRUST, where shown. Contains public sector information licensed
    under the{' '}
    <a
      href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
      target="_blank"
      rel="noopener noreferrer"
    >
      Open Government Licence v3.0
    </a>
    . Provided as is, with no guarantee of accuracy. Not endorsed by Rail Delivery Group or Network Rail.
  </span>
)

export default DataLicenceAttribution
