# Threat model and security notes

Scope: the Unity app, the Android plugin, Firestore and the dashboard, for a student
prototype in a simulated oilfield. Method: list what we protect, who might attack it, and
how (STRIDE), then what we did about it. The October 2026 audit that tested every row below
is written up in [audit-2026-10.md](audit-2026-10.md).

## Assets

1. Inventory truth: who has which tool and its condition.
2. User accounts and roles.
3. History (tracking logs, condition notes) as evidence.

## Threats and controls

Every Firestore control has an allow test and a deny test in `firebase/tests`;
`penetration.rules.test.ts` holds the attacks and `access-matrix.rules.test.ts` checks every
collection against every kind of caller.

| # | Threat (STRIDE) | Example | Control | Where |
|---|---|---|---|---|
| 1 | Spoofing | Someone signs in as another worker | Firebase Auth; one message for wrong email and wrong password; Firebase's built-in rate limiting, with its own "too many tries" message | `FirebaseAuthService`, `LoginScreen`, `dashboard/src/lib/errors.ts` |
| 2 | Elevation of privilege | Employee edits their own role to admin | Only admins write `users/*`, and nobody (admins included) changes their own role or on/off switch | `firestore.rules`, penetration tests "accounts" |
| 3 | Tampering | Modified app issues a tool to someone else, or changes status without a log | Rules check the exact transition, the holder is the caller, and a matching new log exists. Applies to admins too | `firestore.rules`, penetration tests "custody without history" |
| 4 | Tampering | Two people issue the same tool at once | Transaction re-reads status; rules reject `issued → issued` | `FirestoreEquipmentRepository`, `equipment-repo.ts` |
| 5 | Repudiation | "I never had that wrench", or an admin changes custody and blames someone else | Append-only `trackingLogs`, server timestamps, `updatedBy` is always the caller, write-once notes, no log without a real change | rules: `stampedNow`, `hasMatchingNewLog`, `update, delete: if false` |
| 6 | Tampering | Log or note carries made-up or oversized data | Logs copy the tool's place; notes must match the tool's condition, belong to an existing tool, and hold 1 to 500 real characters; every field has a type and size | `firestore.rules`, penetration tests "poisoning the history", "condition notes" |
| 7 | Tampering | A beacon opens the wrong tool | `beacons/{id}` and the tool must point at each other, so one beacon can't belong to two tools; changing a tool's beacon or retiring the tool must release the old link in the same write; the phone also checks the tool carries the beacon back before opening it | `firestore.rules` (`validBeaconLink`, `beaconLinked`, `beaconReleased`), `FirestoreEquipmentRepository.FindByBeaconAsync` |
| 8 | Information disclosure | Signed-out user reads inventory | Every read needs an active profile | rules `isActive()`, access matrix |
| 9 | Information disclosure | Employee lists everyone's history | Employees may only query their own logs | rules + tests |
| 10 | Information disclosure | Password left on phone | Never stored; only email + flag in PlayerPrefs; password field cleared on hide | `PlayerPrefsSessionPreferences`, `LoginScreen` |
| 11 | Information disclosure | Dashboard left signed in on a shared PC | Without "Keep me signed in" the session lives only as long as the tab and ends after 30 idle minutes | `dashboard/src/auth/firebase-session.ts`, `idle-timer.ts` |
| 12 | Elevation of privilege | Admin switched off or demoted while their dashboard is open | The dashboard watches its own profile live and signs out or drops the admin parts at once; the rules refuse anyway | `dashboard/src/auth/session.ts` + tests |
| 13 | Spoofing | Someone broadcasts a copy of a tool's iBeacon id, to open its page or fake "reached" | Accepted for the prototype: both only show information. Issuing, returning and condition changes need the signed-in user to press a button, and the rules check who they are | ADR 0005 |
| 14 | Injection | Tool name containing HTML/script shows on dashboard | Text nodes only; `el()` refuses event-handler attributes, inline styles and script URLs; ESLint bans `innerHTML`, `document.write`, `eval`; CSP on hosting | `dashboard/src/lib/dom.ts` + tests, `eslint.config.js`, `firebase.json` |
| 15 | Injection | Malformed beacon id used as a document path | `BeaconId.TryNormalize` (C#) and `IBeaconId.parse` (Kotlin) accept only `UUID:major:minor`; the rules check the same shape | `BeaconId.cs`, `IBeaconId.kt`, `firestore.rules`, tests |
| 16 | Denial of service | Huge note text or log flooding | Size caps on every text field; no log without a real change | `firestore.rules` |
| 17 | Information disclosure | Dashboard errors reveal internals | Firebase error codes are mapped to plain sentences (`friendlyError` for writes, `friendlyLoadError` for reads and listeners); raw messages are never shown, on the phone either | `dashboard/src/lib/errors.ts`, `GP.Core` `FailureText` + tests |
| 18 | Spoofing | A build meant for the emulators goes online and sends passwords to the visitor's own machine | An emulator build refuses to start on anything but localhost | `dashboard/src/config.ts` + tests |
| 19 | Supply chain | Vulnerable or tampered dependency | Lockfiles, `npm ci`, Dependabot, `npm audit` in CI, Gradle wrapper validation | `.github/` |
| 20 | Secret leak | `google-services.json` or service key pushed | `.gitignore` + gitleaks in CI | `.gitignore`, `ci.yml` |
| 21 | Privacy | Over-broad permissions | The app asks for Bluetooth scan and location (approximate and precise together, as Android 12+ requires) after sign-in, and for the camera only when the camera view is opened ("Find with camera", ADR 0008); the camera picture is shown, never stored or sent. Bluetooth is listen-only (never connects), only beacons with the project UUID are reported, and nothing from the scan is stored or uploaded ([ADR 0005](../adr/0005-beacons-replace-rfid.md)). App-data backup is off (`allowBackup=false`), so the Firebase session and saved email never leave the phone in a backup; per-sample beacon logging and the camera view's walk recording (the phone's path and the signals, no pictures, kept in the app's own files folder) run in development builds only. The hosting `Permissions-Policy` turns off camera, microphone, location, Bluetooth, serial and HID for the dashboard | `AndroidPermissionGate`, `AndroidBeaconScanner`, `AndroidManifest.xml`, `firebase.json` |

## Known gaps (accepted for now)

- **Roles in Firestore, not custom claims.** Each rule check costs a document read. Fine at
  our size; move to custom claims with Cloud Functions if it grows.
- **Firebase App Check is not on yet.** It stops other apps calling our Firebase project with
  our config. Turn it on (Play Integrity for Android, reCAPTCHA Enterprise for web) before any
  real deployment.
- **Admin dashboard has no second factor.** Firebase supports TOTP MFA; enable it for admin
  accounts before real use.
- **Admins edit accounts and tools in the Firebase console**, which skips the rules. The rules
  above protect against the apps and the dashboard; console access must stay with admins.
- **Dev-tool advisories.** `npm audit` in `firebase/` reports 9 advisories (5 high, 4 moderate)
  inside `firebase-tools`' own dependencies (`basic-ftp`, `uuid`, `@opentelemetry/core`). They
  run only on a developer machine, never in the app or dashboard; the only offered "fix" is
  downgrading `firebase-tools`. Runtime and dashboard dependencies audit clean. Dependabot will
  pick up fixes.
- **Employees can read other non-admin profiles** (email, badge number, phone), added with the
  dashboard redesign. Neither app needs it today; drop the employee branch of the `users` read
  rule unless an employee screen is planned.
- **Locations in use can be deleted.** The rules can't see which tools point at a place; only the
  console deletes places today.
- **No cap on how many notes a technician writes**, and the rules don't require a note with a
  condition change.
- **Web and Android API keys are unrestricted.** Restrict the web key to the hosting domains and
  localhost, and the Android key to the package and signing SHA-1, in the Google Cloud console.
- **Auth settings to review in the console:** email-enumeration protection, sign-up and
  self-delete off (accounts are made by admins), a password policy, and only the needed
  authorized domains. Switching someone off should also disable their Auth account, which
  revokes their tokens.
- **GitHub Actions pinned by tag, not commit SHA.** Pin to SHAs once the workflow settles.

## Checklist for every PR that touches data

- [ ] New collection or field has a rule
- [ ] Rule has an allow test and a deny test, and a row in `access-matrix.rules.test.ts`
- [ ] Refused writes stay under the rules budget (`budget.rules.test.ts`)
- [ ] No new `innerHTML`, no new secrets, no logging of beacon ids or emails
