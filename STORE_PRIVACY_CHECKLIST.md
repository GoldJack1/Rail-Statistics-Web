# App Store privacy label and Google Play Data safety checklist

Draft answers based on what the iOS and Android code does today (SDKs, permissions, usage strings). Re-check each row against the live app before you submit. Items marked **(on launch)** only apply once accounts, cloud sync and leaderboards go public.

Third-party SDKs in both apps: Firebase (Analytics, Crashlytics on Android, Performance, Auth, Firestore, Storage, Functions, Messaging, App Check), Google AdMob, RevenueCat, OneSignal, MapLibre. Android also bundles Google Maps and Play Services Location.

## 1. Apple App Store: Data types collected

"Linked to you" means tied to an identity or account. "Tracking" means used to track you across other companies' apps and sites (AdMob).

| Apple category | Data | Collected? | Linked to you? | Used for tracking? | Purpose | Source |
|---|---|---|---|---|---|---|
| Identifiers | Device ID (IDFA, via ATT prompt) | Yes | Yes | Yes, if the user allows tracking | Third-party advertising | AdMob, `NSUserTrackingUsageDescription` |
| Identifiers | User ID (RevenueCat app user ID; account UID on launch) | Yes | Yes | No | App functionality, subscriptions | RevenueCat |
| Usage data | Product interaction (Firebase events such as `onboarding_complete`, `ticket_added`) | Yes | No | No | Analytics | Firebase Analytics |
| Usage data | Advertising data (ad impressions and interactions) | Yes | Yes | Yes | Third-party advertising | AdMob |
| Diagnostics | Crash data, performance data | Yes | No | No | App functionality, analytics | Firebase Performance and Crashlytics |
| Purchases | Purchase history | Yes | Yes | No | App functionality | RevenueCat / StoreKit |
| Contact info | Email address, name | **(on launch)** | Yes | No | App functionality | Firebase Auth |
| User content | Photos (profile photo) | **(on launch)** | Yes | No | App functionality | Firebase Storage |
| User content | Other user content (leaderboard display name, encrypted vault) | **(on launch)** | Yes | No | App functionality | Firestore |
| Location | Precise or coarse location | Check: the code uses location on the device for maps; if nothing is sent off the device, answer "not collected" | | | | CoreLocation, MapKit |

Apple also asks:
- **Privacy policy URL:** https://www.railstatistics.co.uk/privacy
- **Tracking:** yes (AdMob). The ATT prompt text is already in the project.
- **Privacy manifest:** the project has no `PrivacyInfo.xcprivacy`. Add one declaring the required-reason APIs the app uses (for example UserDefaults) and your tracking domains.

## 2. Google Play: Data safety form

Collected means data leaves the device. Shared means given to a third party other than a service provider acting for you.

| Play category | Data type | Collected | Shared | Optional? | Purpose |
|---|---|---|---|---|---|
| App activity | App interactions | Yes | No | No | Analytics |
| App info and performance | Crash logs, diagnostics | Yes | No | No | Analytics, app functionality |
| Device or other IDs | Advertising ID, device or app instance ID | Yes | Yes (AdMob) | No | Advertising, analytics |
| Financial info | Purchase history | Yes | No | No | App functionality (RevenueCat and Play Billing) |
| Personal info | Email, name, user IDs | **(on launch)** | No | Yes (accounts are optional) | Account management |
| Photos and videos | Photos | **(on launch)** | No | Yes | App functionality (profile photo) |
| App activity | Other user-generated content | **(on launch)** | Leaderboard fields are public | Yes | App functionality |
| Location | Approximate or precise | Check: the Android manifest requests fine and coarse location and bundles Google Maps and Play Services Location. If it is only used on the device, answer "not collected" | | | |

Play also asks:
- **Data encrypted in transit:** yes.
- **Users can request deletion:** yes **(on launch)**. Provide a URL or in-app route.
- **Ads:** yes, the app contains ads. The `AD_ID` permission is declared in the manifest.
- **Families / target age:** not for children (under 16, as the policy says). Make sure the age rating matches.

## 3. Things to settle first

1. **Location:** is it ever sent to your servers or Google? This changes the answers above.
2. **Firebase Analytics on iOS and Android:** confirm it is on in both (the iOS code enables collection at launch).
3. **Account deletion route:** needed for both stores once accounts launch.
4. **Profile photo deletion:** confirm the photo is removed when an account is deleted.
5. Keep the store answers and the privacy policy in step. A mismatch is a common review rejection.
