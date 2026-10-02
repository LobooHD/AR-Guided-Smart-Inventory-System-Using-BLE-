# Threat model and security notes

Scope: the Unity app, the Android plugin, Firestore and the dashboard, for a student
prototype in a simulated oilfield. Method: list what we protect, who might attack it, and
how (STRIDE), then what we did about it.

## Assets

1. Inventory truth: who has which tool and its condition.
2. User accounts and roles.
3. History (tracking logs, condition notes) as evidence.

## Threats and controls

| # | Threat (STRIDE) | Example | Control | Where |
|---|---|---|---|---|
| 1 | Spoofing | Someone signs in as another worker | Firebase Auth; generic login errors; Firebase's built-in rate limiting | `FirebaseAuthService`, `LoginScreen` |
| 2 | Elevation of privilege | Employee edits their own role to admin | Users cannot write `users/*` at all; only admins | `firestore.rules`, test "never lets a user promote themselves" |
| 3 | Tampering | Modified app issues a tool to someone else, or changes status without a log | Rules check the exact transition, the holder is the caller, and a matching new log exists | `firestore.rules`, 6 issuing tests |
| 4 | Tampering | Two people issue the same tool at once | Transaction re-reads status; rules reject `issued → issued` | `FirestoreEquipmentRepository` |
| 5 | Repudiation | "I never had that wrench" | Append-only `trackingLogs`, server timestamps, write-once notes | rules: `update, delete: if false` |
| 6 | Information disclosure | Signed-out user reads inventory | Every read needs an active profile | rules `isActive()` |
| 7 | Information disclosure | Employee lists everyone's history | Employees may only query their own logs | rules + test |
| 8 | Information disclosure | Password left on phone | Never stored; only email + flag in PlayerPrefs; password field cleared on hide | `PlayerPrefsSessionPreferences`, `LoginScreen` |
| 9 | Spoofing | Cloned NFC tag | Accepted risk for the prototype; upgrade path is NTAG 424 DNA signed reads | ADR 0002 |
| 10 | Injection | Tool name containing HTML/script shows on dashboard | `textContent` only, ESLint bans `innerHTML`, CSP header on hosting | `dashboard/src/lib/dom.ts`, `firebase.json` |
| 11 | Injection | Malformed tag id used as a document path | `TagId.TryNormalize` allows hex only, fixed lengths | `TagId.cs`, tests |
| 12 | Denial of service | Huge note text | Rules cap notes at 500 chars, names at 80 | `firestore.rules` |
| 13 | Supply chain | Vulnerable or tampered dependency | Lockfiles, `npm ci`, Dependabot, `npm audit` in CI, Gradle wrapper validation | `.github/` |
| 14 | Secret leak | `google-services.json` or service key pushed | `.gitignore` + gitleaks in CI | `.gitignore`, `ci.yml` |
| 15 | Privacy | Over-broad permissions | The app asks only for NFC (install-time) and the camera (when tracking starts). No location or Bluetooth | `AndroidPermissionGate`, `AndroidManifest.xml` |

## Known gaps (accepted for now)

- **Roles in Firestore, not custom claims.** Each rule check costs a document read. Fine at
  our size; move to custom claims with Cloud Functions if it grows.
- **Firebase App Check is not on yet.** It stops other apps calling our Firebase project with
  our config. Turn it on (Play Integrity for Android, reCAPTCHA Enterprise for web) before any
  real deployment.
- **Admin dashboard has no second factor.** Firebase supports TOTP MFA; enable it for admin
  accounts before real use.
- **Dev-tool advisories.** At scaffold time `npm audit` shows 3 advisories (1 high, 2 moderate)
  inside `firebase-tools`' own dependencies. They run only on a developer machine, never in
  the app or dashboard. Runtime dependencies audit clean. Dependabot will pick up fixes.
- **GitHub Actions pinned by tag, not commit SHA.** Pin to SHAs once the workflow settles.

## Checklist for every PR that touches data

- [ ] New collection or field has a rule
- [ ] Rule has an allow test and a deny test
- [ ] No new `innerHTML`, no new secrets, no logging of tag ids or emails
