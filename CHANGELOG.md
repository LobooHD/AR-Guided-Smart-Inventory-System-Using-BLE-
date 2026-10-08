# Changelog

All notable changes to this project go here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Add your change under **Unreleased** in the same pull request as the code.

## [Unreleased]

Each tool now gets a Bluetooth beacon as well as its NFC chip, for a live "getting closer"
hint while tracking ([ADR 0004](docs/adr/0004-ble-beacons-for-proximity.md)). This reverses
the "no Bluetooth" part of ADR 0002 on purpose; the chips stay.

### Added
- Android plugin: listen-only BLE beacon scanner (`BleBeaconScanner`) that recognises the
  tools' own beacons by iBeacon UUID, major and minor, smooths signal strength and reports far,
  near or close, plus "lost" after 5 silent seconds. 25 new unit tests; lint clean.
- Docs: ADR 0004, beacon setup guide (`docs/setup/ble-beacons.md`: "Run in RAM" with
  NanoBeacon Config, never Burn, then hand over to the coin cell), planned `beaconId` field in
  the database schema, two new threat-model rows.

- Database: each tool has a `beaconId` (`UUID:major:minor`, or empty). The rules check its
  shape and let only admins change it; the seed gives the 5 dummy tools minors 1 to 5 and
  refuses one beacon on two tools. The dashboard shows it on the tool panel.

- Phone app: tracking listens for the tool's beacon. A "close" reading shows "Tool close",
  even before the marker is seen, but never "reached" (that still needs the chip tap or the AR
  distance). Bluetooth and location are asked for right after the camera; saying no leaves AR
  guidance working. 31 new core tests (`BeaconId`, `BeaconCue`).

- Unity: **GP > Apply Android Settings** sets the package name (`com.gp.maintenancear`, which
  the Firebase Android app must use), IL2CPP, ARM64 and OpenGL ES 3, and warns if ARCore isn't
  switched on in XR Plug-in Management.

### Fixed
- Android plugin: R8 could strip the beacon classes from a minified Unity build, because only
  the NFC classes had a keep rule.

### Changed
- Existing tool documents need a `beaconId` (`""` is fine) before an admin can edit their
  details; re-run the seed (`npm run seed:reset`) to get it.
- Android plugin manifest asks for Bluetooth scan and precise location (asked at runtime
  only when tracking starts, once the Unity side is wired).


## [0.2.0] - 2026-10-03

Bug and security audit, October 2026. Every item is listed with its test in
[docs/security/audit-2026-10.md](docs/security/audit-2026-10.md).

In short: the database now refuses every change that would leave a gap in a tool's history,
even from an admin; the dashboard got a cleaner structure, real tests and a dozen bug fixes;
and the app no longer freezes or goes quiet in the cases the audit found. Tags are NFC chips
only from this version on.

### What behaves differently now
- Admins can't edit status, holder or condition directly any more. They issue, return and
  change condition through the same logged steps as everyone else.
- A condition change always needs a note, saved together with the change.
- Only tools in storage can be deleted, and new tools always start in storage.
- Nobody can change their own role or switch their own account off.
- The dashboard signs out when the tab closes and after 30 idle minutes, unless
  "Keep me signed in" is ticked.
- AR tracking is only offered for tools that are in storage and have a place.
- Running the seed twice no longer duplicates data; `npm run seed:reset` starts clean.

### Security
- Rules: admins can no longer change custody or condition without a tracking log, sign changes
  with someone else's id, backdate them, retire a tool someone still has, create tools already
  "issued" or stored at a place that doesn't exist, or switch off / demote their own account.
- Rules: logs copy the tool's place; notes must match the tool's condition, belong to an existing
  tool and hold real text; "condition" logs need a real change; chip links and tools must point at
  each other; places need numeric coordinates; every field has a type and size limit.
- Rules: each update checks only the transition that fits, staying inside Firestore's
  1000-expression budget (new `budget.rules.test.ts`).
- Dashboard: session ends with the tab unless "Keep me signed in" is ticked, and after 30 idle
  minutes; a switched-off or demoted account is signed out or downgraded at once; raw Firebase
  errors are never shown; `el()` refuses event-handler attributes and script URLs; stricter
  ESLint (no `eval`, `document.write`); more hosting headers (`object-src 'none'`,
  `Permissions-Policy`, `X-Frame-Options`, COOP, `noindex`).

### Fixed
- Dashboard: signing in with an employee or switched-off account reset the form silently; a
  profile arriving after sign-out could open the dashboard; any change to any tool rebuilt the
  open panel; a deleted tool stayed open with working buttons; "Retrying..." when nothing
  retried; a production build made with the emulator setting crashed on start.
- Seed: a typo in `issuedTo` seeded the tool as available; re-running duplicated notes and logs;
  notes shared one timestamp (random order); a fake "condition changed" entry for every tool.
- Firebase: `npm test` failed while the dev emulators were running (own ports now).
- App: a dismissed camera prompt froze the Tracking screen; a condition note and its change were
  two separate writes; the equipment list's error message was invisible; AR tracking was offered
  for tools that are out; unknown chips did nothing; double taps opened a page twice; startup
  errors left a blank screen; "with you" counted every free tool when nobody was signed in.
- Docs: the emulator password in getting-started didn't match the seed.

### Added
- Dashboard: search and status/condition filters, loading and empty states, take-back
  confirmation, condition changes and notes with a required explanation (technicians too),
  live notes and users, offline banner, selection kept in the address, phone layout,
  keyboard and screen-reader support for rows.
- App: NFC on/off hint on Home, search by category, serial and holder, clear messages when a
  tool can't be tracked.
- Seed: data validation before writing, fixed ids, `npm run seed:reset`, a switched-off demo
  account, a clear message when the emulators aren't running.
- Tests: 287 rules and seed tests (was 25), 72 dashboard tests (was 3), 74 Unity core tests
  (was 30).

### Changed
- Tags are now RFID (NFC) chips only, one per tool. Bluetooth beacons are removed from the
  app, the Android plugin, the schema (`beaconId`) and the docs. ADR 0002 is rewritten.
- AR tracking: tapping the tracked tool's chip confirms "You've reached the equipment".
- The app asks only for camera access; no location or Bluetooth permission.
- No external RFID reader is planned; the phone's NFC is the only reader.

### Removed
- BLE scanner bridge, RSSI distance estimator and their tests.

## [0.1.0] - 2026-10-02

First scaffold: research done, every part of the system has a home and a passing test suite.

### Added
- Research write-up and three ADRs: Firebase over a local-only DB, NFC + BLE tags, UI Toolkit.
- Docs folder with frontend, backend and database-schema architecture, UI style guide,
  threat model and setup guide.
- Firestore schema, security rules and 25 emulator tests covering issue, return,
  condition notes, roles and tracking logs.
- Seed script with 4 users (admin, technician, two employees) and 5 dummy tools.
- Unity 6 project skeleton with AR Foundation 6.6: login with remember me, home,
  all-equipment tab (issued and available together), equipment page with the latest two
  technician notes, tracking screen with AR arrows (left, right, forward, back, tool close,
  reached) driven by a marker origin plus Bluetooth distance.
- Editor menu `GP > Build Main Scene` that generates the scene.
- In-memory demo backend so the UI runs in the Editor before Firebase is set up.
- 35 C# unit tests for guidance, RSSI distance, tag ids, remember me and permissions,
  runnable with plain .NET in CI.
- Android library (Kotlin) with an NFC reader-mode bridge and a filtered BLE beacon scanner.
- Admin web dashboard (Vite + TypeScript) with the same black and cyan theme.
- GitHub Actions CI, Dependabot, gitleaks secret scanning, PR template.
