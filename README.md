# Shelfinder: AR-guided maintenance and smart inventory

Shelfinder is the app's working name; the repository and code still use the project's short name, GP.

An Android app that helps oilfield technicians find tools and keep inventory honest.
Hold the phone next to a tool to open its page (or pick it from "Tools near you"), issue or
return it, read the technician's condition notes, and see any tool on the room's plan. An admin dashboard shows the same data live.

> Status: **0.2.0 prototype.** The scaffold has been through a bug and security audit; see
> [docs/security/audit-2026-10.md](docs/security/audit-2026-10.md).
> Features are filled in step by step from here. See [CHANGELOG.md](CHANGELOG.md).

## How it fits together

```mermaid
flowchart LR
    Tags["Bluetooth beacon<br/>on each tool"] -. "iBeacon broadcast" .-> App["Unity AR app<br/>(Samsung phone)"]
    App <--> FB["Firebase<br/>Auth + Firestore + Rules"]
    Dash["Admin dashboard<br/>(browser)"] <--> FB
```

## Repository layout

| Path | What it is |
|---|---|
| `unity/GPMaintenanceAR/` | Unity 6 LTS project: screens, room plan, Firebase client |
| `unity/CoreTests/` | Runs the Unity core logic tests with plain .NET (used by CI) |
| `android/gp-native/` | Kotlin Android library: BLE beacon scanner for Unity |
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
- **One Bluetooth beacon per tool, no RFID chips.** The phone listens for the tools' iBeacons: holding it next to a tool opens the tool's page, "Tools near you" lists what is close, and on a tool's page the beacon's signal finishes the last metre once the room's plan has brought you close. Each beacon is set up with "Run in RAM" and never burned. [ADR 0004](docs/adr/0004-ble-beacons-for-proximity.md), [ADR 0005](docs/adr/0005-beacons-replace-rfid.md)
- **UI Toolkit** so the theme is one file (`Theme.uss`), shared in look with the dashboard. [ADR 0003](docs/adr/0003-unity-ui-toolkit.md)

## Tests

| Suite | Count | Runs with |
|---|---|---|
| Unity core logic (guidance, beacons, nearby list, remember me, permissions, search, notes) | 126 | `dotnet test unity/CoreTests` |
| Firestore rules and seed (penetration tests, access matrix, transitions, budget, seed data) | 297 | `cd firebase && npm test` |
| Dashboard logic (config, session races, permissions, search, mapping, XSS guard, idle sign-out) | 72 | `cd dashboard && npm test` |
| Android plugin (iBeacon ids, signal smoothing, proximity, beacon tracking) | 33 | `./gradlew :nativebridge:testDebugUnitTest` |

The October 2026 audit (bugs, security findings, how each was tested) is in
[docs/security/audit-2026-10.md](docs/security/audit-2026-10.md).

## Team

Mohammed Sadeq, Mohammed AlQattan, Salem Khraibut, Mohammed AlSaleh, Jaseem Altaweel.
Supervisor: Dr. Shehroz Khan. American University of the Middle East.

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
