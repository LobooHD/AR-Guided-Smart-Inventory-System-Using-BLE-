# Frontend architecture

Two frontends share one database and one look: the **Unity AR app** on the phone and the
**admin dashboard** in the browser.

## 1. Unity app (`unity/GPMaintenanceAR`)

### Layers

Each folder under `Assets/_Project/Scripts` is its own assembly (`.asmdef`), so Unity
refuses to compile a dependency that points the wrong way.

```mermaid
flowchart TD
    App["GP.App<br/>composition root"] --> UI["GP.UI<br/>screens, router"]
    App --> AR["GP.AR<br/>marker, arrows"]
    App --> Infra["GP.Infrastructure<br/>Android bridges, PlayerPrefs, demo data"]
    App --> FB["GP.Firebase<br/>Auth + Firestore"]
    UI --> Core["GP.Core<br/>domain, rules, guidance math<br/>(no UnityEngine)"]
    AR --> Core
    Infra --> Core
    FB --> Core
```

| Assembly | Owns | Must not |
|---|---|---|
| `GP.Core` | Domain models, service interfaces, `EquipmentPolicy`, `SessionStartup`, `DirectionResolver`, `CueStabilizer`, `BeaconCue`, `TagId`, `BeaconId` | Reference UnityEngine or Firebase |
| `GP.Infrastructure` | Android RFID (NFC) reader and BLE beacon scanner wrappers, permission prompts, PlayerPrefs, main-thread dispatcher, demo data | Know about screens |
| `GP.Firebase` | Firebase Auth and Firestore implementations | Leak Firebase types past its interfaces |
| `GP.UI` | Router, screens, list binder, badges | Touch AR Foundation or Firebase |
| `GP.AR` | Marker origin, arrow view, guidance loop | Know about screens |
| `GP.App` | Wiring everything together | Contain business logic |

`GP.Firebase` only compiles when the Firebase Unity SDK is installed (it uses a version
define). Without it the Editor runs on the in-memory demo backend, so UI work never waits
on backend setup.

### Screens

One `UIDocument`, one `ScreenRouter`. Each screen is a UXML layout plus a small controller.

| Screen | Layout | Controller | What it does |
|---|---|---|---|
| Login | `Login.uxml` | `LoginScreen` | Email, password, remember me |
| Home | `Home.uxml` | `HomeScreen` | Greeting, role, inventory summary, scan hint |
| Equipment tab | `EquipmentList.uxml` | `EquipmentListScreen` | Every tool in one list, filter chips, search |
| Equipment page | `EquipmentDetail.uxml` | `EquipmentDetailScreen` | Status, condition, holder, last user, last 2 notes, issue/return, note editor for technicians |
| Tracking | `Tracking.uxml` | `TrackingScreen` | Pick a tool, AR overlay with the cue and distance |

A bottom tab bar (`TabBar.uxml`) links Home, Equipment and Tracking.

### Scan to open

```mermaid
sequenceDiagram
    participant Tag as NFC tag
    participant K as NfcReaderBridge (Kotlin)
    participant R as AndroidNfcTagReader (C#)
    participant S as ScanCoordinator
    participant DB as Firestore
    participant UI as EquipmentDetailScreen
    Tag->>K: tap (reader mode)
    K->>R: onTagScanned("04A1...")  [binder thread]
    R->>R: TagId.TryNormalize
    R->>S: TagScanned  [main thread via dispatcher]
    S->>DB: tags/{id} then equipment/{id}
    S->>UI: Navigate(EquipmentDetail, id)
```

Scans are ignored until someone is signed in.

### Remember me

`SessionStartup` owns the rule, and it is unit tested:

- Sign in with the box ticked: store the email and the flag (never the password).
- Next launch with the flag on and a stored Firebase session: skip login.
- Next launch with the flag off: sign the stored session out and show login.
- Disabled accounts are signed out on resume, because the token refresh fails.

### AR guidance

1. `TrackingScreen` asks the router-independent `IGuidanceSession` to start.
2. `AppBootstrap` asks for camera access, then turns on the AR root.
3. `MarkerOrigin` waits for the printed marker and stores its pose.
4. Each frame `ArGuidanceController` turns the tool's stored position into world space,
   feeds camera direction and AR distance to `DirectionResolver`, smooths the
   result with `CueStabilizer`, and tells `GuidanceArrowView` and the UI.
5. If the tool has a `beaconId`, `Begin` also starts `AndroidBeaconScanner` (Kotlin
   `BleBeaconScanner`), which reports `FAR`, `NEAR` or `CLOSE` from smoothed signal strength
   ([ADR 0004](../adr/0004-ble-beacons-for-proximity.md)). `BeaconCue.Blend` turns "close" into
   "Tool close", even before the marker is seen, but never into "reached". Bluetooth and
   location are asked for right after the camera; if the user says no, AR guidance carries on
   without the beacon. Scanning stops when tracking ends or the app goes to the background.
6. While tracking, `ScanCoordinator` hands any chip tap to `TryConfirmTag` first. If it is the
   tracked tool, guidance switches to "reached" instead of opening the tool's page.

| Cue | When |
|---|---|
| Forward | Tool within ±30° of where you face |
| Left / Right | Between 30° and 150° to that side |
| Backward | Behind you (beyond 150°) |
| Tool close | Within 3 m by AR, or the tool's beacon reads `CLOSE` ([ADR 0004](../adr/0004-ble-beacons-for-proximity.md)) |
| You've reached the equipment | Within 1 m by AR, or the user taps the tool's RFID chip |

### Threading

Android calls NFC, beacon and permission callbacks off Unity's main thread. They never touch Unity objects;
they post to `MainThreadDispatcher`, which runs the work in `Update`.

## 2. Admin dashboard (`dashboard/`)

Vite + TypeScript with no UI framework. Small modules, one job each. Logic that decides
something (config, permissions, search, mapping, session ordering) lives in pure modules with
unit tests; the views only draw and wire events.

| File | Job |
|---|---|
| `src/main.ts` | Checks the config, then swaps login, loading, problem and dashboard views as the session changes |
| `src/config.ts` | Reads `.env.local`; refuses an emulator build anywhere but localhost; explains missing settings |
| `src/firebase.ts` | Starts Firebase (email/password Auth only) and the emulator switch |
| `src/auth/session.ts` | Who is signed in, kept live: watches the user's profile, so being switched off or demoted takes effect at once. Firebase is injected, so ordering races are unit tested |
| `src/auth/firebase-session.ts` | Firebase side of sign-in; "Keep me signed in" picks the persistence |
| `src/auth/profile.ts` | Who may use the dashboard (active admin or technician) and the message when not |
| `src/auth/idle-timer.ts` | Signs shared-computer sessions out after 30 idle minutes |
| `src/auth/login-view.ts` | The sign-in form |
| `src/app/app-shell.ts` | The signed-in layout: top bar, banners, table and panel side by side (stacked on phones), selected tool kept in the address (`#tool=`) |
| `src/app/banners.ts`, `status-screens.ts` | Offline and error banners; loading and problem pages |
| `src/equipment/equipment-repo.ts` | Live equipment, history and notes; take back, condition change with its note, add note (all transactions) |
| `src/equipment/equipment-policy.ts` | Which actions a person sees (mirrors the rules). Add an action here |
| `src/equipment/equipment-filter.ts` | Search and filters |
| `src/equipment/equipment-mapper.ts` | Firestore documents to types, defensively |
| `src/equipment/equipment-table.ts`, `equipment-toolbar.ts` | The table and its search and filter chips |
| `src/equipment/detail-panel.ts`, `action-form.ts` | The side panel, updated in place; confirm and note forms |
| `src/users/*` | Live user list (admins) |
| `src/lib/schema.ts` | Collection names, allowed values and limits (mirror of the rules) |
| `src/lib/dom.ts` | `el()` helper: text only through text nodes, unsafe attributes refused |
| `src/lib/errors.ts` | Firebase errors to plain sentences |

ESLint bans `innerHTML`, `document.write`, `eval` and friends so Firestore data can never become
markup or code. Adding a screen means a `mountX(host, ctx)` that returns its cleanup, the same
pattern as `mountUsers`.

## Design tokens

Both frontends use the same token names (`--gp-color-accent` and so on). See
[`../design/ui-style-guide.md`](../design/ui-style-guide.md).
