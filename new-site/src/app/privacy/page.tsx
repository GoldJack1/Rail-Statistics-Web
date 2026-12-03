'use client'

import React, { useEffect, useMemo, useState } from 'react'
import BUTLink from '@/components/buttons/other/BUTLink'
import {
  LegalDocsSectionNav,
  legalDocsSubsectionId,
  type LegalDocsSection,
} from '@/components/misc/LegalDocsSectionNav/LegalDocsSectionNav'
import { PageTopHeader } from '@/components/misc'
import './PrivacyPolicyPage.css'

const SECTIONS: LegalDocsSection[] = [
  { id: 'section-1', label: '1. Who We Are' },
  { id: 'section-2', label: '2. Information We Collect' },
  { id: 'section-3', label: '3. Accounts, Cloud Sync and Leaderboards' },
  { id: 'section-4', label: '4. Payments and Subscriptions' },
  { id: 'section-5', label: '5. Third-Party Services – Advertising' },
  { id: 'section-6', label: '6. Data Sharing and Who Processes Your Data' },
  { id: 'section-7', label: '7. Why We Use Your Data' },
  { id: 'section-8', label: '8. How Long We Keep Data' },
  { id: 'section-9', label: '9. Your Rights' },
  { id: 'section-10', label: '10. International Transfers' },
  { id: 'section-11', label: "11. Children's Privacy" },
  { id: 'section-12', label: '12. Security' },
  { id: 'section-13', label: '13. Changes to this Privacy Policy' },
  { id: 'section-14', label: '14. Contact Us' },
]

const PrivacyPolicyPage: React.FC = () => {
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
        title="Privacy Policy"
        subtitle="Last updated December 3, 2026"
        actionButton={{ to: '/', label: 'Back to home' }}
      />
      <div className="privacy-page legal-docs-page">
        <div className="privacy-layout legal-docs-layout station-details-layout">
          <LegalDocsSectionNav
            sections={sections}
            activeSectionId={activeSectionId}
            onSelect={handleSelectSection}
            ariaLabel="Privacy Policy sections"
          />

          <main className="privacy-content legal-docs-main station-details-main">
            <div className="legal-docs-card">
              <p className="privacy-intro">
                Thank you for using Rail Statistics (&quot;we,&quot; &quot;our,&quot; or &quot;us&quot;). Your privacy is important, and this Privacy Policy explains how your information is collected, used, and protected.
              </p>

              {activeSectionId === 'section-1' && (
                <section id="section-1" className="privacy-section">
                  <h2>1. Who We Are</h2>
                  <p>
                    The data controller is Jack Wingate, trading as Rail Statistics, 1 Runtlings Lane, Wakefield, West Yorkshire WF5 8JL, England. You can contact us at <BUTLink href="mailto:support@railstatistics.co.uk">support@railstatistics.co.uk</BUTLink>.
                  </p>
                </section>
              )}

              {activeSectionId === 'section-2' && (
                <section id="section-2" className="privacy-section">
                  <h2>2. Information We Collect</h2>
                  <h3 id={legalDocsSubsectionId('Device and diagnostic information')}>Device and diagnostic information</h3>
                  <p>
                    The Rail Statistics apps and website collect technical information such as device model, operating system version, app version, a pseudonymous device or installation identifier, crash reports and performance measurements. We use Google Firebase services, such as crash reporting, performance monitoring, app integrity checks (App Check) and, on the website, analytics, to keep the service stable and to understand which features are used.
                  </p>
                  <h3 id={legalDocsSubsectionId('Push notifications')}>Push notifications</h3>
                  <p>
                    If you allow notifications, a push token for your device is processed by OneSignal and by Apple (APNs) or Google (Firebase Cloud Messaging) so that we can send you messages. You can turn notifications off in your device settings.
                  </p>
                  <h3 id={legalDocsSubsectionId('1.1 – Local Data Storage')}>1.1 – Local Data Storage</h3>
                  <p>
                    The app allows you to import data (e.g., station visits and ticket data) from files on your device. Imported data stays on your device unless you choose to turn on cloud sync (see section 3). Imported data can also appear on your other devices via the widget functionality provided by Apple&apos;s ecosystem.
                  </p>
                  <h3 id={legalDocsSubsectionId('Advertising and train times')}>Advertising and train times</h3>
                  <p>
                    Advertising is covered in section 5. Train times and maps are covered in section 6.
                  </p>
                </section>
              )}

              {activeSectionId === 'section-3' && (
                <section id="section-3" className="privacy-section">
                  <h2>3. Accounts, Cloud Sync and Leaderboards</h2>
                  <h3 id={legalDocsSubsectionId('Optional accounts')}>Optional accounts</h3>
                  <p>
                    Accounts are optional. If you create a Rail Statistics account on the website or apps, we process your email address, display name, username and sign-in data (including authenticator-app two-factor authentication details) in a dedicated Google Firebase project.
                  </p>
                  <h3 id={legalDocsSubsectionId('Cloud sync and your recovery key')}>Cloud sync and your recovery key</h3>
                  <p>
                    If you turn on cloud sync, your station visits and ticket diaries are stored on Google Cloud servers through Firebase as end-to-end encrypted data. When you create your account you are given a unique recovery key. Your data stays encrypted until you enter that key on your device. Rail Statistics cannot read the contents of your synced data and we do not have access to it.
                  </p>
                  <p>
                    Because we cannot read it, we also cannot recover it for you. If you lose your recovery key, reset your password, or delete your account, your synced data is deleted automatically and cannot be restored. Keep your recovery key somewhere safe.
                  </p>
                  <h3 id={legalDocsSubsectionId('Leaderboards')}>Leaderboards</h3>
                  <p>
                    Leaderboards are optional. If you join, we publish your aggregate visit counts and the profile display fields you choose to share (such as your display name). You can leave a leaderboard at any time in your account settings.
                  </p>
                  <h3 id={legalDocsSubsectionId('Deleting your account')}>Deleting your account</h3>
                  <p>
                    You can delete your account from your account settings, or by emailing <BUTLink href="mailto:support@railstatistics.co.uk">support@railstatistics.co.uk</BUTLink>. Deleting your account deletes your profile and your synced data. We may keep limited records where the law requires us to.
                  </p>
                </section>
              )}

              {activeSectionId === 'section-4' && (
                <section id="section-4" className="privacy-section">
                  <h2>4. Payments and Subscriptions</h2>
                  <p>
                    Rail Statistics offers paid subscriptions (Standard Premium and First Class).
                    Depending on where you subscribe, payments are processed by different providers:
                  </p>
                  <ul>
                    <li>
                      <strong>Apple App Store / iOS:</strong> In-app purchases are managed by Apple.
                      Payment details are processed by Apple; Rail Statistics does not collect or
                      store your card details. See{' '}
                      <BUTLink
                        href="https://www.apple.com/legal/privacy/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Apple&apos;s Privacy Policy
                      </BUTLink>
                      .
                    </li>
                    <li>
                      <strong>Google Play / Android:</strong> In-app purchases are managed by Google.
                      Payment details are processed by Google; Rail Statistics does not collect or
                      store your card details. See{' '}
                      <BUTLink
                        href="https://policies.google.com/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Google&apos;s Privacy Policy
                      </BUTLink>
                      .
                    </li>
                  </ul>
                  <p>
                    Your subscription status is linked to your Rail Statistics account (where you have one) through RevenueCat, which manages subscription entitlements for us. RevenueCat receives an app user ID and your purchase status, not your payment details.
                  </p>
                </section>
              )}

              {activeSectionId === 'section-5' && (
                <section id="section-5" className="privacy-section">
                  <h2>5. Third-Party Services – Advertising</h2>
                  <h3 id={legalDocsSubsectionId('Mobile app – Google AdMob')}>
                    Mobile app – Google AdMob
                  </h3>
                  <p>
                    The Rail Statistics mobile app uses Google AdMob to serve advertisements. When you first launch the app, you will be asked to consent to advertising data collection. This data is securely stored, managed, and processed by Google in compliance with applicable privacy laws, including the GDPR where it applies. For more details, please review <BUTLink href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Google&apos;s privacy policy</BUTLink> and <BUTLink href="https://support.google.com/admob/answer/6128543" target="_blank" rel="noopener noreferrer">Google&apos;s AdMob help on privacy</BUTLink>.
                  </p>
                  <h3 id={legalDocsSubsectionId('Website – Google AdSense')}>
                    Website – Google AdSense
                  </h3>
                  <p>
                    The Rail Statistics website (including <BUTLink href="https://railstatistics.co.uk" target="_blank" rel="noopener noreferrer">railstatistics.co.uk</BUTLink>) uses Google AdSense to display advertisements. Google and its partners may collect and process information — such as cookies, device identifiers, IP address, and browsing activity on our site — to show ads, measure performance, and (where permitted) personalise advertising.
                  </p>
                  <p>
                    You can learn how Google uses data when you use our sites or apps in <BUTLink href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer">Google&apos;s partner sites policy</BUTLink>, and review <BUTLink href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Google&apos;s privacy policy</BUTLink>. Visitors in the UK, European Economic Area, and Switzerland are shown Google&apos;s consent message (via AdSense Privacy &amp; messaging) so they can accept, decline, or manage options for advertising cookies and personalised ads before that processing takes place. You can also manage ad personalisation via <BUTLink href="https://adssettings.google.com/" target="_blank" rel="noopener noreferrer">Google Ads Settings</BUTLink>.
                  </p>
                </section>
              )}

              {activeSectionId === 'section-6' && (
                <section id="section-6" className="privacy-section">
                  <h2>6. Data Sharing and Who Processes Your Data</h2>
                  <p>
                    We do not sell your personal data. We share data only with the providers below so that the service works, where the law requires it, or to protect our rights. Data you import into the app from files stays on your device unless you turn on cloud sync, and may appear on your other devices through on-device features provided by your platform (for example Apple widgets).
                  </p>
                  <ul>
                    <li><strong>Google Firebase:</strong> crash reports, performance, app integrity checks, website analytics, sign-in and encrypted cloud sync, and delivery of station data. They may receive device and diagnostic data, your IP address and, for accounts, the data described in section 3.</li>
                    <li><strong>Google AdMob (apps) and Google AdSense (website):</strong> advertising. They may receive device identifiers, your IP address and ad interactions, with your consent where the law requires it (see section 5).</li>
                    <li><strong>OneSignal, Apple (APNs) and Google (Firebase Cloud Messaging):</strong> push notifications. They may receive your push token and device and app version.</li>
                    <li><strong>RevenueCat:</strong> subscription entitlements. It may receive an app user ID and your purchase status.</li>
                    <li><strong>Apple and Google:</strong> App Store and Google Play purchases. They handle your payment; we do not see your card details.</li>
                    <li><strong>Netlify and our server provider:</strong> serving the website and train times data. They may receive your IP address and request details in server logs.</li>
                    <li><strong>Protomaps, OpenStreetMap and OpenRailwayMap:</strong> map tiles and railway overlays. They may receive your IP address and the map area you view.</li>
                  </ul>
                  <h3 id={legalDocsSubsectionId('Train times and maps')}>Train times and maps</h3>
                  <p>
                    When you look up departures, services or units, your request (the station, service or date you ask for, plus the technical information any web request carries, such as your IP address) is sent to Rail Statistics servers, which fetch the data from our own rail data service. Map views load map tiles and railway overlays from the providers above, and those providers may receive your IP address when your device or our servers fetch tiles. Train data is supplied by Rail Delivery Group and Network Rail; they do not receive your personal data from us.
                  </p>
                </section>
              )}

              {activeSectionId === 'section-7' && (
                <section id="section-7" className="privacy-section">
                  <h2>7. Why We Use Your Data</h2>
                  <p>
                    Under UK GDPR we rely on these legal bases:
                  </p>
                  <ul>
                    <li><strong>Legitimate interests</strong> to keep the service secure, stable and working (crash reports, performance, integrity checks and server logs) and to answer your enquiries.</li>
                    <li><strong>Consent</strong> for advertising identifiers and personalised ads, and for push notifications. You can withdraw consent at any time through the consent message, your device settings or by contacting us.</li>
                    <li><strong>Contract</strong> to provide features you ask for, such as running your account, cloud sync and any subscription you buy.</li>
                    <li><strong>Legal obligation</strong> where the law requires us to keep records or respond to lawful requests.</li>
                  </ul>
                </section>
              )}

              {activeSectionId === 'section-8' && (
                <section id="section-8" className="privacy-section">
                  <h2>8. How Long We Keep Data</h2>
                  <ul>
                    <li>Crash, performance and analytics data is kept by Google for the periods set in its Firebase settings, and no longer than we need it.</li>
                    <li>Server logs are kept only as long as needed to run and secure the service.</li>
                    <li>Push tokens are kept until you turn notifications off or remove the app.</li>
                    <li>Account profile data is kept until you delete your account. Encrypted synced data is deleted when you lose your recovery key, reset your password or delete your account (see section 3).</li>
                    <li>Emails you send us are kept for as long as needed to deal with your enquiry.</li>
                    <li>Data stored only on your device stays there until you delete it or the app.</li>
                  </ul>
                </section>
              )}

              {activeSectionId === 'section-9' && (
                <section id="section-9" className="privacy-section">
                  <h2>9. Your Rights</h2>
                  <p>
                    Under UK data protection law you can ask us to give you a copy of your personal data, correct it, delete it, restrict or object to our processing, and move it to another provider. To use these rights, email <BUTLink href="mailto:support@railstatistics.co.uk">support@railstatistics.co.uk</BUTLink>. We aim to reply within one month.
                  </p>
                  <p>
                    We cannot read your encrypted synced data, so we cannot give you a copy of it or recover it. You can view and export it in the app while you hold your recovery key.
                  </p>
                  <p>
                    If you are unhappy with how we handle your data, you can complain to the Information Commissioner&apos;s Office at <BUTLink href="https://ico.org.uk" target="_blank" rel="noopener noreferrer">ico.org.uk</BUTLink>. We would appreciate the chance to put things right first.
                  </p>
                </section>
              )}

              {activeSectionId === 'section-10' && (
                <section id="section-10" className="privacy-section">
                  <h2>10. International Transfers</h2>
                  <p>
                    Google, Apple, OneSignal and RevenueCat may process data in the United States and other countries. Where they do, they rely on safeguards recognised under UK law, such as the UK-US data bridge or standard contractual clauses with the UK addendum.
                  </p>
                </section>
              )}

              {activeSectionId === 'section-11' && (
                <section id="section-11" className="privacy-section">
                  <h2>11. Children&apos;s Privacy</h2>
                  <p>
                    Rail Statistics is not intended for people under 16. We do not knowingly collect personal data from children under 16. If you believe a child has given us personal data, contact us and we will delete it.
                  </p>
                </section>
              )}

              {activeSectionId === 'section-12' && (
                <section id="section-12" className="privacy-section">
                  <h2>12. Security</h2>
                  <p>
                    We protect your information with measures such as encryption in transit, access controls and, for cloud sync, end-to-end encryption (see section 3). Data you import into the app stays on your device unless you turn on cloud sync. No method of storage or transmission is completely secure, so we cannot guarantee absolute security.
                  </p>
                </section>
              )}

              {activeSectionId === 'section-13' && (
                <section id="section-13" className="privacy-section">
                  <h2>13. Changes to this Privacy Policy</h2>
                  <p>
                    We may update this policy from time to time. The &quot;Last updated&quot; date at the top shows when it last changed. For material changes we will tell you in the app or on the website.
                  </p>
                </section>
              )}

              {activeSectionId === 'section-14' && (
                <section id="section-14" className="privacy-section">
                  <h2>14. Contact Us</h2>
                  <p>
                    For any questions or concerns about this Privacy Policy, email us at <BUTLink href="mailto:support@railstatistics.co.uk">support@railstatistics.co.uk</BUTLink>. By using Rail Statistics, you acknowledge this Privacy Policy.
                  </p>
                </section>
              )}
            </div>
          </main>
        </div>
      </div>
    </div>
  )
}

export default PrivacyPolicyPage
