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
    App --> Infra["GP.Infrastructure<br/>Android bridges, PlayerPrefs, demo data"]
    App --> FB["GP.Firebase<br/>Auth + Firestore"]
    UI --> Core["GP.Core<br/>domain, rules, guidance math<br/>(no UnityEngine)"]
    AR --> Core
    Infra --> Core
    FB --> Core
```

| Assembly | Owns | Must not |
|---|---|---|
| `GP.Core` | Domain models, service interfaces, `EquipmentPolicy`, `SessionStartup`, `DirectionResolver`, `CueStabilizer`, `BeaconCue`, `BeaconId`, `NearbyBeacons`, `PhoneTrack`, and `GP.Core.Ar` (lining the room up with the camera by walking: `WalkAligner`, `ClockOffset`, `PoseHistory`, `RigidFit2D`, ADR 0008) | Reference UnityEngine or Firebase |
| `GP.Infrastructure` | Android BLE beacon scanner wrapper, permission prompts, PlayerPrefs, main-thread dispatcher, demo data | Know about screens |
| `GP.Firebase` | Firebase Auth and Firestore implementations | Leak Firebase types past its interfaces |
| `GP.UI` | Router, screens, list binder, badges | Touch AR Foundation or Firebase |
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
| Tracking | `Tracking.uxml` | `TrackingScreen` | Pick any tool with a beacon or a storage spot; the room plan with the tool's dot from the fixed receivers, and the beacon's own signal (proximity and a rough distance) for the last metre |

A bottom tab bar (`TabBar.uxml`) links Home, Equipment and Tracking.

The Android Back button goes through `ScreenRouter.GoBack` and each screen's `OnBack`: Tracking
steps from AR to the finder to the picker, other screens go to the previous one, and at Home or
Login the app goes to the background. The equipment page follows the live list, so a tool issued,
changed or removed by someone else redraws (a removed tool says so). While a save runs only the
action buttons are disabled, never Back. Errors reach the screen through `GP.Core`'s
`FailureText` (offline, no permission, conflict), never as raw exception text, and a listener the
server stops (account switched off, role changed) shows its error instead of freezing the list.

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
([ADR 0005](../adr/0005-beacons-replace-rfid.md)). Android 12+ only shows the location prompt
when approximate and precise location are asked for together, so both are. With Location
switched off Android delivers no scan results, so Home and Tracking say "Location is off"
instead of "listening". The plugin checks Bluetooth every second: switching it off reports every
beacon lost at once, and switching it back on restarts the scan. Frames without a real signal
(Android's RSSI 127) are ignored, and a beacon link only opens a tool that carries that beacon.

While it scans, the phone also broadcasts as an iBeacon itself (`BeaconAdvertiser` in the
plugin, started and stopped together with the scan): the project UUID, major 2 for "a person"
(the tools are major 1) and a minor each installation picks at random once and keeps in
PlayerPrefs (`PhoneBeaconNumber`), so the fixed receivers place the phone on the room map the
way they place a tool, under `BeaconId.ForPhone(minor)`. The frame is non-connectable, with the
usual -59 dBm measured power. Android 12+ asks for `BLUETOOTH_ADVERTISE` in the same prompt as
scanning; a phone whose chipset can't advertise logs a line and scans as before. Screens read
the phone's own id from `ScreenServices.PhoneBeaconId`.

### Remember me

`SessionStartup` owns the rule, and it is unit tested:

- Sign in with the box ticked: store the email and the flag (never the password).
- Next launch with the flag on and a stored Firebase session: skip login.
- Next launch with the flag off: sign the stored session out and show login.
- On resume `SessionStartup.RecheckAsync` checks the session again: a switched-off or deleted
  account goes to Login with "You were signed out", otherwise the fresh profile replaces the old
  one. Issue, return and note transactions read `users/{uid}` too, so they always write the
  current name, which the rules compare.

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
| `src/auth/session.ts` | Who is signed in, kept live: watches the user's profile, so being switched off or demoted takes effect at once. A missing profile only counts when the server says so; an answer from the cache shows "Can't reach the server" and recovers by itself. Firebase is injected, so ordering races are unit tested |
| `src/auth/firebase-session.ts` | Firebase side of sign-in; "Keep me signed in" picks the persistence |
| `src/auth/profile.ts` | Who may use the dashboard (active admin or technician) and the message when not |
| `src/auth/idle-timer.ts` | Signs shared-computer sessions out after 30 idle minutes |
| `src/auth/login-view.ts` | The sign-in form |
| `src/app/app-shell.ts` | The signed-in layout: sidebar (Dashboard, Equipment, Users, Tracking, Settings), top bar with live counts, one search box and the account, banners, and the page the address names |
| `src/app/router.ts` | Which page is open, kept in the address (`#/equipment?tab=idle&tool=eq-1`); old `#tool=` links still work |
| `src/app/live-data.ts` | One set of live listeners per session: tools, places, the accounts this person may see, when each borrowed tool's session started, who reported each damaged tool. Reports when the database can't be reached (answers only from the cache) and when lookups failed, and treats an empty cache-only answer as still loading |
| `src/app/ui.ts`, `banners.ts`, `status-screens.ts` | Shared blocks (badges, avatars, empty, loading and error states); `shellProblem()` picks the one banner to show (offline, database unreachable, list stopped, lookups failed, with "Try again"); loading and problem pages |
| `src/dashboard/overview-page.ts` | Dashboard: the six inventory numbers, tools in use with timers, tools in maintenance |
| `src/equipment/equipment-status.ts` | **The** status rules: All, Active (borrowed), Idle (in storage and working), Maintenance (damaged), Offline (beacon offline; never guessed). Counts and search. Every page uses it |
| `src/equipment/maintenance.ts` | Tells general notes from damage reports and repairs, finds the damage report, and when a borrowing session started, all from stored notes and logs |
| `src/equipment/equipment-page.ts`, `equipment-badges.ts` | Equipment Management: status tabs with counts, tool cards, the detail panel |
| `src/equipment/equipment-repo.ts` | Live equipment, places, history and notes; take back, condition change with its note, add note (all transactions) |
| `src/equipment/equipment-policy.ts` | Which actions a person sees (mirrors the rules). Add an action here |
| `src/equipment/equipment-mapper.ts` | Firestore documents to types, defensively |
| `src/equipment/detail-panel.ts`, `action-form.ts` | The side panel, updated in place: borrowing timer, beacon, maintenance notes, history; confirm and note forms |
| `src/users/users-page.ts`, `user-mapper.ts`, `users-repo.ts` | User Management board (Users, then Technicians, then Admins), who has which tool with a timer each, call buttons, admins set phone numbers |
| `src/tracking/tracking-page.ts` | Equipment Tracking: explains that finding tools happens in the phone app, and lists each tool's beacon and place. No scanning or map in the browser |
| `src/settings/settings-page.ts` | The account, how this browser keeps the session, which database, sign out |
| `src/lib/clock.ts` | Session timers: worked out from the stored start every second, so a refresh can't reset them |
| `src/lib/icons.ts` | Line icons built as SVG elements (never parsed from text) |
| `src/lib/schema.ts` | Collection names, allowed values and limits (mirror of the rules) |
| `src/lib/dom.ts` | `el()` helper: text only through text nodes, unsafe attributes refused |
| `src/lib/errors.ts` | Firebase errors to plain sentences |

ESLint bans `innerHTML`, `document.write`, `eval` and friends so Firestore data can never become
markup or code. Adding a page means a `createXPage(ctx)` returning `{ element, update, destroy }`,
a case in `app-shell.ts` and a sidebar entry. Pages read from `live-data.ts` instead of opening
their own listeners, so every page shows the same numbers.

## Design tokens

The phone app and the dashboard share one look: near-black background, lighter rounded cards, white
for the selected tab, lime for the main action. Only the sizes differ (touch targets on the phone). See [`../design/ui-style-guide.md`](../design/ui-style-guide.md).
