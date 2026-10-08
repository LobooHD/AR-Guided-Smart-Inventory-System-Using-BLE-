# GP: AR-guided maintenance and smart inventory

An Android app that helps oilfield technicians find tools and keep inventory honest.
Tap a tool's NFC tag to open its page, issue or return it, read the technician's condition
notes, and follow AR arrows to any tool. An admin dashboard shows the same data live.

> Status: **0.2.0 prototype.** The scaffold has been through a bug and security audit; see
> [docs/security/audit-2026-10.md](docs/security/audit-2026-10.md).
> Features are filled in step by step from here. See [CHANGELOG.md](CHANGELOG.md).

## How it fits together

```mermaid
flowchart LR
    Tags["RFID (NFC) chip<br/>on each tool"] -. tap .-> App["Unity AR app<br/>(Samsung phone)"]
    App <--> FB["Firebase<br/>Auth + Firestore + Rules"]
    Dash["Admin dashboard<br/>(browser)"] <--> FB
```

## Repository layout

| Path | What it is |
|---|---|
| `unity/GPMaintenanceAR/` | Unity 6 LTS project: screens, AR guidance, Firebase client |
| `unity/CoreTests/` | Runs the Unity core logic tests with plain .NET (used by CI) |
| `android/gp-native/` | Kotlin Android library: RFID (NFC) chip reader and BLE beacon scanner for Unity |
| `firebase/` | Firestore rules, rules tests, indexes, seed data |
| `dashboard/` | Admin web dashboard (Vite + TypeScript) |
| `docs/` | Research, ADRs, architecture, schema, design, security, setup |
| `.github/` | CI workflow, Dependabot, PR template |

## Quick start

Full steps: [docs/setup/getting-started.md](docs/setup/getting-started.md).

```bash
git lfs install
cd firebase && npm ci && npm run emulators     # terminal 1
cd firebase && npm run seed                    # terminal 2
cd dashboard && cp .env.example .env.local && npm ci && npm run dev
```

Then open `unity/GPMaintenanceAR` in Unity 6.3 LTS and run **GP > Build Main Scene**.
Unity creates `.meta` files on first open; commit them.

## Key decisions

- **Firebase**, not a local-only database, because the app and dashboard share data. Firestore's offline cache covers dead zones. [ADR 0001](docs/adr/0001-firebase-firestore-over-local-db.md)
- **RFID chips only.** One NFC RFID chip per tool (Samsung phones read 13.56 MHz chips natively). AR arrows lead to the stored spot and a chip tap confirms it. [ADR 0002](docs/adr/0002-rfid-chips-only.md)
- **Plus a Bluetooth beacon per tool** for a live "getting closer" hint while tracking. The phone only listens; each beacon is set up with "Run in RAM" and never burned. [ADR 0004](docs/adr/0004-ble-beacons-for-proximity.md)
- **UI Toolkit** so the black and cyan theme is one file. [ADR 0003](docs/adr/0003-unity-ui-toolkit.md)

## Tests

| Suite | Count | Runs with |
|---|---|---|
| Unity core logic (guidance, beacons, tags, remember me, permissions, scans, search, notes) | 105 | `dotnet test unity/CoreTests` |
| Firestore rules and seed (penetration tests, access matrix, transitions, budget, seed data) | 297 | `cd firebase && npm test` |
| Dashboard logic (config, session races, permissions, search, mapping, XSS guard, idle sign-out) | 72 | `cd dashboard && npm test` |
| Android plugin (tag id hex, iBeacon ids, signal smoothing, proximity) | 27 | `./gradlew :nativebridge:testDebugUnitTest` |

The October 2026 audit (bugs, security findings, how each was tested) is in
[docs/security/audit-2026-10.md](docs/security/audit-2026-10.md).

## Team

Mohammed Sadeq, Mohammed AlQattan, Salem Khraibut, Mohammed AlSaleh, Jaseem Altaweel.
Supervisor: Dr. Shehroz Khan. American University of the Middle East.

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
