'use client'

import React, { useEffect, useMemo, useState } from 'react'
import BUTLink from '@/components/buttons/other/BUTLink'
import {
  LegalDocsSectionNav,
  legalDocsSubsectionId,
  type LegalDocsSection,
} from '@/components/misc/LegalDocsSectionNav/LegalDocsSectionNav'
import { PageTopHeader } from '@/components/misc'
import './EulaPage.css'

const SECTIONS: LegalDocsSection[] = [
  { id: 'section-1', label: '1. The Application' },
  { id: 'section-2', label: '2. Scope of Licence' },
  { id: 'section-3', label: '3. Technical Requirements' },
  { id: 'section-4', label: '4. Maintenance and Support' },
  { id: 'section-5', label: '5. Use of Data' },
  { id: 'section-6', label: '6. User-Generated Contributions' },
  { id: 'section-7', label: '7. Contribution Licence' },
  { id: 'section-8', label: '8. Liability' },
  { id: 'section-9', label: '9. Warranty' },
  { id: 'section-10', label: '10. Product Claims' },
  { id: 'section-11', label: '11. Accounts and Cloud Sync' },
  { id: 'section-12', label: '12. Contact Information' },
  { id: 'section-13', label: '13. Termination' },
  { id: 'section-14', label: '14. Third-Party Terms and Beneficiary' },
  { id: 'section-15', label: '15. Intellectual Property Rights' },
  { id: 'section-16', label: '16. Applicable Law' },
  { id: 'section-17', label: '17. Miscellaneous' },
  { id: 'section-18', label: '18. Subscriptions' },
  { id: 'section-19', label: '19. Promotion and Use of Our Content' },
]

const EulaPage: React.FC = () => {
  const sections = useMemo(() => SECTIONS, [])
  const [activeSectionId, setActiveSectionId] = useState<string>(sections[0].id)

  useEffect(() => {
    const syncActiveSectionFromHash = () => {
      const hashId = window.location.hash.replace('#', '')
      if (sections.some((section) => section.id === hashId)) {
        setActiveSectionId(hashId)
      }
    }

    window.addEventListener('hashchange', syncActiveSectionFromHash)
    syncActiveSectionFromHash()

    return () => {
      window.removeEventListener('hashchange', syncActiveSectionFromHash)
    }
  }, [sections])

  const handleSelectSection = (sectionId: string) => {
    setActiveSectionId(sectionId)
    if (typeof window !== 'undefined') {
      window.location.hash = sectionId
    }
  }

  return (
    <div className="container container--station-details">
      <PageTopHeader
        title="END USER LICENCE AGREEMENT"
        subtitle="Last updated December 3, 2026"
        actionButton={{ to: '/', label: 'Back to home' }}
      />
      <div className="eula-page legal-docs-page">
        <div className="eula-layout legal-docs-layout station-details-layout">
          <LegalDocsSectionNav
            sections={sections}
            activeSectionId={activeSectionId}
            onSelect={handleSelectSection}
            ariaLabel="EULA sections"
          />

          <main className="eula-content legal-docs-main station-details-main">
            <div className="legal-docs-card">
              {activeSectionId === 'section-1' && (
                <section className="eula-section">
                  <h2 id="section-1">1. THE APPLICATION</h2>
                  <p>
                    Rail Statistics (&apos;Licensed Application&apos;) is software that lets you keep track of railway stations you have visited, record rail tickets and fares, view live and historical train times, and see maps and statistics. It is provided for iOS and Android devices (&apos;Devices&apos;) and as a website at railstatistics.co.uk.
                  </p>
                  <p>
                    The Licensed Application is not tailored to comply with industry-specific regulations (Health Insurance Portability and Accountability Act (HIPAA), Federal Information Security Management Act (FISMA), etc.), so if your interactions would be subjected to such laws, you may not use this Licensed Application. You may not use the Licensed Application in a way that would violate the Gramm-Leach-Bliley Act (GLBA).
                  </p>
                  <div className="eula-intro-block">
                    <p className="eula-intro">
                      Rail Statistics is licensed to You (End-User) by Rail Statistics, located and registered at 1 Runtlings Lane, Wakefield, West Yorkshire WF5 8JL, England (&apos;Licensor&apos;), for use only under the terms of this Licence Agreement.
                    </p>
                    <p className="eula-intro">
                      By downloading the Licensed Application from Apple&apos;s software distribution platform (&apos;App Store&apos;) and Google&apos;s software distribution platform (&apos;Play Store&apos;), and any update thereto (as permitted by this Licence Agreement), You indicate that You agree to be bound by all of the terms and conditions of this Licence Agreement, and that You accept this Licence Agreement.
                    </p>
                    <p className="eula-intro">
                      Rail Statistics, not the Services, is solely responsible for the Licensed Application and the content thereof. This Licence Agreement may not provide for usage rules for the Licensed Application that are in conflict with the latest Apple Media Services Terms and Conditions and Google Play Terms of Service (&apos;Usage Rules&apos;). Rail Statistics acknowledges that it had the opportunity to review the Usage Rules and this Licence Agreement is not conflicting with them.
                    </p>
                    <p className="eula-intro">
                      Rail Statistics when purchased or downloaded through the Services, is licensed to You for use only under the terms of this Licence Agreement. The Licensor reserves all rights not expressly granted to You. Rail Statistics is to be used on devices that operate with Apple&apos;s operating systems (&apos;iOS&apos; and &apos;Mac OS&apos;) or Google&apos;s operating system (&apos;Android&apos;).
                    </p>
                  </div>
                </section>
              )}

              {activeSectionId === 'section-2' && (
                <section className="eula-section">
                  <h2 id="section-2">2. SCOPE OF LICENCE</h2>
                <ul>
                  <li id={legalDocsSubsectionId('2.1')}><strong>2.1</strong> You are given a non-transferable, non-exclusive, non-sublicensable licence to install and use the Licensed Application on any Devices that You (End-User) own or control and as permitted by the Usage Rules, with the exception that such Licensed Application may be accessed and used by other accounts associated with You (End-User, The Purchaser) via Family Sharing or volume purchasing.</li>
                  <li id={legalDocsSubsectionId('2.2')}><strong>2.2</strong> This licence will also govern any updates of the Licensed Application provided by Licensor that replace, repair, and/or supplement the first Licensed Application, unless a separate licence is provided for such update, in which case the terms of that new licence will govern.</li>
                  <li id={legalDocsSubsectionId('2.3')}><strong>2.3</strong> You may not share or make the Licensed Application available to third parties (unless to the degree allowed by the Usage Rules, and with Rail Statistics&apos;s prior written consent), sell, rent, lend, lease or otherwise redistribute the Licensed Application.</li>
                  <li id={legalDocsSubsectionId('2.4')}><strong>2.4</strong> You may not reverse engineer, translate, disassemble, integrate, decompile, remove, modify, combine, create derivative works or updates of, adapt, or attempt to derive the source code of the Licensed Application, or any part thereof (except with Rail Statistics&apos;s prior written consent).</li>
                  <li id={legalDocsSubsectionId('2.5')}><strong>2.5</strong> You may not copy (excluding when expressly authorised by this licence and the Usage Rules) or alter the Licensed Application or portions thereof. You may create and store copies only on devices that You own or control for backup keeping under the terms of this licence, the Usage Rules, and any other terms and conditions that apply to the device or software used. You may not remove any intellectual property notices. You acknowledge that no unauthorised third parties may gain access to these copies at any time. If you sell your Devices to a third party, you must remove the Licensed Application from the Devices before doing so.</li>
                  <li id={legalDocsSubsectionId('2.6')}><strong>2.6</strong> Violations of the obligations mentioned above, as well as the attempt of such infringement, may be subject to prosecution and damages.</li>
                  <li id={legalDocsSubsectionId('2.7')}><strong>2.7</strong> Licensor reserves the right to modify the terms and conditions of licensing.</li>
                  <li id={legalDocsSubsectionId('2.8')}><strong>2.8</strong> Nothing in this licence should be interpreted to restrict third-party terms. When using the Licensed Application, You must ensure that You comply with applicable third-party terms and conditions.</li>
                </ul>
              </section>
            )}

            {activeSectionId === 'section-3' && (
              <section className="eula-section">
                <h2 id="section-3">3. TECHNICAL REQUIREMENTS</h2>
                <ul>
                  <li id={legalDocsSubsectionId('3.1')}><strong>3.1</strong> The Licensed Application requires iOS 17.5 or later, or Android 7.0 (API level 24) or later. Licensor recommends using the latest version of your operating system.</li>
                  <li id={legalDocsSubsectionId('3.2')}><strong>3.2</strong> Licensor attempts to keep the Licensed Application updated so that it complies with modified/new versions of the firmware and new hardware. You are not granted rights to claim such an update.</li>
                  <li id={legalDocsSubsectionId('3.3')}><strong>3.3</strong> You acknowledge that it is Your responsibility to confirm and determine that the app end-user device on which You intend to use the Licensed Application satisfies the technical specifications mentioned above.</li>
                  <li id={legalDocsSubsectionId('3.4')}><strong>3.4</strong> Licensor reserves the right to modify the technical specifications as it sees appropriate at any time.</li>
                </ul>
              </section>
            )}

            {activeSectionId === 'section-4' && (
              <section className="eula-section">
                <h2 id="section-4">4. MAINTENANCE AND SUPPORT</h2>
                <ul>
                  <li id={legalDocsSubsectionId('4.1')}><strong>4.1</strong> The Licensor is solely responsible for providing any maintenance and support services for this Licensed Application. You can reach the Licensor at the email address listed in the App Store or Play Store Overview for this Licensed Application.</li>
                  <li id={legalDocsSubsectionId('4.2')}><strong>4.2</strong> Rail Statistics and the End-User acknowledge that the Services have no obligation whatsoever to furnish any maintenance and support services with respect to the Licensed Application.</li>
                </ul>
              </section>
            )}

            {activeSectionId === 'section-5' && (
              <section className="eula-section">
                <h2 id="section-5">5. USE OF DATA</h2>
                <p>
                  You acknowledge that Licensor will be able to access and adjust Your downloaded Licensed Application content and Your personal information, and that Licensor&apos;s use of such material and information is subject to Your legal agreements with Licensor and Licensor&apos;s privacy policy, which can be accessed via Settings &gt; About App &gt; Privacy Policy, or by visiting <BUTLink href="https://www.railstatistics.co.uk/privacy" target="_blank" rel="noopener noreferrer">http://www.railstatistics.co.uk/privacy</BUTLink>.
                </p>
                <p>
                  You acknowledge that the Licensor may periodically collect and use technical data and related information about your device, system, and application software, and peripherals, offer product support, facilitate the software updates, and for purposes of providing other services to you (if any) related to the Licensed Application. Licensor may also use this information to improve its products or to provide services or technologies to you, as long as it is in a form that does not personally identify you.
                </p>
              </section>
            )}

            {activeSectionId === 'section-6' && (
              <section className="eula-section">
                <h2 id="section-6">6. USER-GENERATED CONTRIBUTIONS</h2>
                <p>
                  The Licensed Application may invite you to chat, contribute to, or participate in blogs, message boards, online forums, and other functionality, and may provide you with the opportunity to create, submit, post, display, transmit, perform, publish, distribute, or broadcast content and materials to us or in the Licensed Application, including but not limited to text, writings, video, audio, photographs, graphics, comments, suggestions, or personal information or other material (collectively, &apos;Contributions&apos;). Contributions may be viewable by other users of the Licensed Application and through third-party websites or applications. As such, any Contributions you transmit may be treated as non-confidential and non-proprietary.
                </p>
                <p>When you create or make available any Contributions, you represent and warrant that:</p>
                <ol>
                  <li>Your Contributions do not infringe proprietary rights of any third party.</li>
                  <li>You are the creator and owner of or have the necessary licences and rights to use and authorise the use of your Contributions.</li>
                  <li>You have written consent from every identifiable individual in your Contributions.</li>
                  <li>Your Contributions are not false, inaccurate, or misleading.</li>
                  <li>Your Contributions are not unsolicited advertising or spam.</li>
                  <li>Your Contributions are not obscene, violent, harassing, or otherwise objectionable.</li>
                  <li>Your Contributions do not ridicule, mock, or abuse anyone.</li>
                  <li>Your Contributions are not used to harass or promote violence.</li>
                  <li>Your Contributions do not violate any applicable law.</li>
                  <li>Your Contributions do not violate privacy or publicity rights.</li>
                  <li>Your Contributions do not violate laws concerning child pornography or the well-being of minors.</li>
                  <li>Your Contributions do not include offensive comments connected to race, gender, etc.</li>
                  <li>Your Contributions do not otherwise violate any provision of this Licence Agreement.</li>
                </ol>
                <p>Any use of the Licensed Application in violation of the foregoing violates this Licence Agreement and may result in termination or suspension of your rights.</p>
              </section>
            )}

            {activeSectionId === 'section-7' && (
              <section className="eula-section">
                <h2 id="section-7">7. CONTRIBUTION LICENCE</h2>
                <p>
                  By posting a Contribution that other users can see (for example a leaderboard display name or the profile fields you choose to share), you give us a non-exclusive, worldwide, royalty-free licence to host and display it in the Licensed Application for as long as it is posted. You keep ownership of it. Data you sync with end-to-end encryption is private to you and is not a Contribution.
                </p>
                <p>
                  We may remove public Contributions that break this Licence Agreement. We are not liable for statements in your Contributions and have no obligation to monitor them.
                </p>
              </section>
            )}

            {activeSectionId === 'section-8' && (
              <section className="eula-section">
                <h2 id="section-8">8. LIABILITY</h2>
                <ul>
                  <li id={legalDocsSubsectionId('8.1')}><strong>8.1</strong> Licensor&apos;s responsibility in the case of violation of obligations and tort shall be limited to intent and gross negligence. In case of a breach of essential contractual duties, Licensor shall also be liable for slight negligence. Liability is limited to foreseeable, contractually typical damages, except for injuries to life, limb, or health.</li>
                  <li id={legalDocsSubsectionId('8.2')}><strong>8.2</strong> Licensor takes no accountability for damages caused by a breach of duties in Section 2. You are required to use backup functions to avoid data loss.</li>
                  <li id={legalDocsSubsectionId('8.3')}><strong>8.3</strong> Licensor takes no responsibility if unsafe use or misuse of the application on railway/metro/tram networks causes injuries or breaches of the network/service/operators terms of service or condtion of carriage; the liability falls on the user.</li>
                  <li id={legalDocsSubsectionId('8.4')}><strong>8.4</strong> Live and historical train information (departures, platforms, delays, cancellations, carriage and unit details, and journey maps) comes from third-party sources, including Rail Delivery Group (Darwin and Historical Service Performance, via the Rail Data Marketplace) and Network Rail. It is provided &apos;as is&apos; and may be late, incomplete or wrong. Do not rely on it for safety or for time-critical decisions; check station announcements and operator information. Rail Statistics is independent and is not endorsed by Rail Delivery Group, Network Rail, Transport for London or any train operator, and none of them are liable for the information shown. Map data comes from OpenStreetMap contributors and other providers named in the app, and is shown for general guidance only; do not use it for navigation or for any activity that depends on precise positions.</li>
                </ul>
              </section>
            )}

            {activeSectionId === 'section-9' && (
              <section className="eula-section">
                <h2 id="section-9">9. WARRANTY</h2>
                <ul>
                  <li id={legalDocsSubsectionId('9.1')}><strong>9.1</strong> Licensor warrants the application is free of malware at the time of download and works as described in documentation.</li>
                  <li id={legalDocsSubsectionId('9.2')}><strong>9.2</strong> No warranty is provided for applications that are non-executable due to unauthorised modification, inappropriate handling, or use with inappropriate hardware/software.</li>
                  <li id={legalDocsSubsectionId('9.3')}><strong>9.3</strong> You must inspect the application immediately and notify Rail Statistics of issues within fourteen (14) days of discovery.</li>
                  <li id={legalDocsSubsectionId('9.4')}><strong>9.4</strong> If defective, Rail Statistics may remedy the situation or provide a substitute.</li>
                  <li id={legalDocsSubsectionId('9.5')}><strong>9.5</strong> In case of warranty failure, you may notify the Store Operator for a refund of the purchase price. The Store Operator has no other warranty obligations.</li>
                  <li id={legalDocsSubsectionId('9.6')}><strong>9.6</strong> For entrepreneurs, claims expire after twelve (12) months; for consumers, statutory periods apply.</li>
                </ul>
              </section>
            )}

            {activeSectionId === 'section-10' && (
              <section className="eula-section">
                <h2 id="section-10">10. PRODUCT CLAIMS</h2>
                <p>
                  Rail Statistics, not the Services, is responsible for addressing claims relating to the Licensed Application, including product liability, legal/regulatory non-conformance, and consumer protection or privacy claims.
                </p>
              </section>
            )}

            {activeSectionId === 'section-11' && (
              <section className="eula-section">
                <h2 id="section-11">11. ACCOUNTS AND CLOUD SYNC</h2>
                <ul>
                  <li id={legalDocsSubsectionId('11.1')}><strong>11.1</strong> Accounts are optional. If you create one, you must give accurate information, keep your sign-in details safe, and set up two-factor authentication where we require it.</li>
                  <li id={legalDocsSubsectionId('11.2')}><strong>11.2</strong> If you turn on cloud sync, your synced data is stored end-to-end encrypted. You are given a unique recovery key when you create your account, and your data stays encrypted until you enter it. Licensor cannot read your synced data and cannot recover it for you.</li>
                  <li id={legalDocsSubsectionId('11.3')}><strong>11.3</strong> If you lose your recovery key, reset your password or delete your account, your synced data is deleted automatically and cannot be restored. You are responsible for keeping your recovery key safe.</li>
                  <li id={legalDocsSubsectionId('11.4')}><strong>11.4</strong> You can close your account at any time from your account settings. Licensor may suspend or close accounts that break this Licence Agreement or put other users or the service at risk.</li>
                  <li id={legalDocsSubsectionId('11.5')}><strong>11.5</strong> Leaderboards are optional. If you join one, the visit counts and profile display fields you choose to share are visible to other users until you leave.</li>
                </ul>
              </section>
            )}

            {activeSectionId === 'section-12' && (
              <section className="eula-section">
                <h2 id="section-12">12. CONTACT INFORMATION</h2>
                <p>
                  For inquiries or complaints, contact:
                </p>
                <p className="eula-address">
                  Jack Wingate<br />
                  1 Runtlings Lane<br />
                  Wakefield, West Yorkshire WF5 8JL<br />
                  England
                </p>
                <p>
                  <BUTLink href="mailto:enquires@railstatistics.co.uk">enquires@railstatistics.co.uk</BUTLink>
                </p>
              </section>
            )}

            {activeSectionId === 'section-13' && (
              <section className="eula-section">
                <h2 id="section-13">13. TERMINATION</h2>
                <p>
                  The licence is valid until terminated by Rail Statistics or You. Rights terminate automatically without notice if you fail to adhere to any terms. Upon termination, you must stop all use and destroy all copies of the application.
                </p>
              </section>
            )}

            {activeSectionId === 'section-14' && (
              <section className="eula-section">
                <h2 id="section-14">14. THIRD-PARTY TERMS OF AGREEMENTS AND BENEFICIARY</h2>
                <p>
                  Rail Statistics will comply with applicable third-party terms. Apple and Google and their subsidiaries are third-party beneficiaries of this EULA and have the right to enforce it against You.
                </p>
              </section>
            )}

            {activeSectionId === 'section-15' && (
              <section className="eula-section">
                <h2 id="section-15">15. INTELLECTUAL PROPERTY RIGHTS</h2>
                <p>
                  In the event of a third-party IP infringement claim, Rail Statistics (not the Services) is solely responsible for the investigation, defence, and settlement.
                </p>
                <p>
                  Rail Statistics, including its name, logo, app and website design, software, text and train graphics, is owned by or licensed to Licensor and protected by copyright and other intellectual property rights. All rights are reserved except as expressly stated in this Licence Agreement. Third-party data and map content shown in the Licensed Application remain the property of their owners and are used under their own licences.
                </p>
                <p>
                  Rail Statistics is created, owned and controlled solely by Licensor. No employer, company, organisation or other third party owns Rail Statistics, or has any right to control it or to claim that it does. This does not affect third-party data, maps and software components used under their own licences, or the rights of Apple and Google described in section 14. Nothing in this Licence Agreement transfers ownership of, or any right to control, Rail Statistics to anyone.
                </p>
              </section>
            )}

            {activeSectionId === 'section-16' && (
              <section className="eula-section">
                <h2 id="section-16">16. APPLICABLE LAW</h2>
                <p>
                  This agreement is governed by the laws of England and Wales.
                </p>
              </section>
            )}

            {activeSectionId === 'section-17' && (
              <section className="eula-section">
                <h2 id="section-17">17. MISCELLANEOUS</h2>
                <ul>
                  <li id={legalDocsSubsectionId('17.1')}><strong>17.1</strong> If any term becomes invalid, the remaining provisions remain valid. Invalid terms will be replaced by valid ones achieving the primary purpose.</li>
                  <li id={legalDocsSubsectionId('17.2')}><strong>17.2</strong> Amendments are only valid if laid down in writing.</li>
                </ul>
              </section>
            )}

            {activeSectionId === 'section-18' && (
              <section className="eula-section">
                <h2 id="section-18">18. SUBSCRIPTIONS</h2>
                <p>Some features need a paid subscription (&apos;Standard Premium&apos; or &apos;First Class&apos;). Prices and renewal periods are shown before you buy.</p>
                <ul>
                  <li id={legalDocsSubsectionId('18.1')}><strong>18.1</strong> Subscriptions are bought through the Apple App Store or Google Play and are charged to your Apple or Google account when you confirm the purchase.</li>
                  <li id={legalDocsSubsectionId('18.2')}><strong>18.2</strong> Subscriptions renew automatically at the same price and length unless you cancel at least 24 hours before the end of the current period. Licensor may change prices with notice; a change applies from your next renewal.</li>
                  <li id={legalDocsSubsectionId('18.3')}><strong>18.3</strong> You can manage or cancel a subscription in your Apple ID or Google Play subscription settings. Deleting the app does not cancel a subscription. You keep access until the end of the period you paid for.</li>
                  <li id={legalDocsSubsectionId('18.4')}><strong>18.4</strong> Apple and Google handle refunds under their own policies. Your statutory rights are not affected.</li>
                  <li id={legalDocsSubsectionId('18.5')}><strong>18.5</strong> Any unused part of a free trial ends when you buy a subscription.</li>
                </ul>
              </section>
            )}

            {activeSectionId === 'section-19' && (
              <section className="eula-section">
                <h2 id="section-19">19. PROMOTION AND USE OF OUR CONTENT</h2>
                <p>This section applies to anyone who talks about, reviews, shows or promotes Rail Statistics, whether or not they have downloaded the Licensed Application.</p>
                <ul>
                  <li id={legalDocsSubsectionId('19.1')}><strong>19.1</strong> You are welcome to promote, review and discuss Rail Statistics in videos, blogs, websites, forums, social media and similar places, including by showing screenshots or screen recordings of the Licensed Application.</li>
                  <li id={legalDocsSubsectionId('19.2')}><strong>19.2</strong> When you do, you must credit Rail Statistics as the source and include a link to railstatistics.co.uk. In a video, put the credit and link in the description or on screen. In an article or post, put them next to the content. Where a platform does not allow links, name &apos;Rail Statistics (railstatistics.co.uk)&apos;.</li>
                  <li id={legalDocsSubsectionId('19.3')}><strong>19.3</strong> You must not present Rail Statistics, or any part of it, as your own work, or suggest that you created, own, control or are affiliated with it, or that Licensor endorses you or your content, unless Licensor has agreed in writing. You must also not claim, or suggest, that any employer, company, organisation or other person owns or controls Rail Statistics.</li>
                  <li id={legalDocsSubsectionId('19.4')}><strong>19.4</strong> Failing to credit Rail Statistics, or crediting it incorrectly, including claiming the Licensed Application or its content as your own, breaches Licensor&apos;s intellectual property rights and this Licence Agreement. Licensor may ask you to correct or remove the content, and you may be liable for infringement and for damages.</li>
                  <li id={legalDocsSubsectionId('19.5')}><strong>19.5</strong> <strong>Train graphics.</strong> The train and unit graphics created by Rail Statistics may be used as illustrations in documentation, videos, blogs, websites and forums, provided that you credit &apos;Rail Statistics&apos; and link to railstatistics.co.uk next to or with the graphic, and do not remove any credit or mark already on it. You may not sell the graphics, include them in a product or service that competes with Rail Statistics, edit them in a way that misleads, or present them as your own. Jack Wingate asserts his moral right to be identified as the author of the graphics and other Rail Statistics content.</li>
                  <li id={legalDocsSubsectionId('19.6')}><strong>19.6</strong> Clause 19.5 does not give you any rights in third-party material shown in the Licensed Application, such as map data, rail data or logos of train operators. Those remain subject to their owners&apos; terms.</li>
                  <li id={legalDocsSubsectionId('19.7')}><strong>19.7</strong> For any other use of Rail Statistics content, including commercial use, ask first at <BUTLink href="mailto:enquires@railstatistics.co.uk">enquires@railstatistics.co.uk</BUTLink>.</li>
                  <li id={legalDocsSubsectionId('19.8')}><strong>19.8</strong> Honest reviews, criticism and opinion about Rail Statistics are welcome, and nothing in this Licence Agreement limits your right to give them.</li>
                  <li id={legalDocsSubsectionId('19.9')}><strong>19.9</strong> You must not, in connection with Rail Statistics: (a) state as fact something about Rail Statistics or Licensor that you know, or ought to know, is false or misleading, including false claims about what the Licensed Application does, collects or costs; (b) impersonate Rail Statistics or Licensor, or use the name, logo or graphics to make a copy, fake app, fake support channel or other material look official; or (c) publish defamatory statements about Licensor, or about Jack Wingate as an individual. Licensor may ask you to correct or remove content that breaks this clause and reserves all legal rights and remedies, including for defamation, malicious falsehood and infringement.</li>
                  <li id={legalDocsSubsectionId('19.10')}><strong>19.10</strong> You must not harass, threaten or abuse Licensor or Jack Wingate, publish their private information (other than to a regulator, court or the police), or make false allegations about them. Licensor may suspend or end your licence under section 13 for a breach of this section, and may report the matter to the relevant platform or authority.</li>
                </ul>
              </section>
            )}
            </div>
          </main>
        </div>
      </div>
    </div>
  )
}

export default EulaPage
