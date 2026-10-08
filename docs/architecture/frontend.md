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
| `GP.Core` | Domain models, service interfaces, `EquipmentPolicy`, `SessionStartup`, `DirectionResolver`, `CueStabilizer`, `BeaconCue`, `BeaconId`, `NearbyBeacons` | Reference UnityEngine or Firebase |
| `GP.Infrastructure` | Android BLE beacon scanner wrapper, permission prompts, PlayerPrefs, main-thread dispatcher, demo data | Know about screens |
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
| Home | `Home.uxml` | `HomeScreen` | Greeting, role, inventory summary, Tools near you |
| Equipment tab | `EquipmentList.uxml` | `EquipmentListScreen` | Every tool in one list, filter chips, search |
| Equipment page | `EquipmentDetail.uxml` | `EquipmentDetailScreen` | Status, condition, holder, last user, last 2 notes, issue/return, note editor for technicians |
| Tracking | `Tracking.uxml` | `TrackingScreen` | Pick any tool with a beacon or a storage spot; AR arrows to the shelf for tools in storage, beacon-only guidance (proximity and a rough distance) for tools someone has |

A bottom tab bar (`TabBar.uxml`) links Home, Equipment and Tracking.

### Beacons: nearby list and hold to open

```mermaid
sequenceDiagram
    participant B as Beacon (iBeacon)
    participant K as BleBeaconScanner (Kotlin)
    participant R as AndroidBeaconScanner (C#)
    participant C as BeaconCoordinator
    participant DB as Firestore
    participant UI as EquipmentDetailScreen
    B->>K: broadcast, about once a second
    K->>K: smooth RSSI, FAR / NEAR / CLOSE / IMMEDIATE
    K->>R: onBeaconUpdate(id, rssi, "IMMEDIATE")  [Android main thread]
    R->>C: ProximityChanged  [Unity main thread via dispatcher, only on change]
    C->>C: NearbyBeacons.Update (Home's "Tools near you")
    C->>DB: IMMEDIATE: beacons/{id} then equipment/{id}
    C->>UI: Navigate(EquipmentDetail, id)
```

The plugin scans for every beacon with the project UUID (`BeaconId.ProjectUuid`) while someone
is signed in and the app is on screen; it stops on the login screen and in the background.
Bluetooth and location are asked for the first time Home opens after sign-in. Without them the
app still works, just without the nearby list and hold to open
([ADR 0005](../adr/0005-beacons-replace-rfid.md)).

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
5. Each frame it also reads the tracked tool's beacon from `NearbyBeacons`. `BeaconCue.Blend`
   turns `CLOSE` into "Tool close" and `IMMEDIATE` into "reached", even before the marker is seen.
6. While tracking, `BeaconCoordinator` asks `IsTracking` before opening a page: holding the phone
   against the tracked tool means "reached" there, not "open its page".

| Cue | When |
|---|---|
| Forward | Tool within ±30° of where you face |
| Left / Right | Between 30° and 150° to that side |
| Backward | Behind you (beyond 150°) |
| Tool close | Within 3 m by AR, or the tool's beacon reads `CLOSE` |
| You've reached the equipment | Within 1 m by AR, or the phone is held against the tool's beacon (`IMMEDIATE`) |

### Threading

Android calls beacon and permission callbacks off Unity's main thread. They never touch Unity objects;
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
