# Changelog

All notable changes to this project go here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Add your change under **Unreleased** in the same pull request as the code.

## [Unreleased]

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
