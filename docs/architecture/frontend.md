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
| `GP.Core` | Domain models, service interfaces, `EquipmentPolicy`, `SessionStartup`, `DirectionResolver`, `CueStabilizer`, `TagId` | Reference UnityEngine or Firebase |
| `GP.Infrastructure` | Android RFID (NFC) reader wrapper, permission prompts, PlayerPrefs, main-thread dispatcher, demo data | Know about screens |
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
5. While tracking, `ScanCoordinator` hands any chip tap to `TryConfirmTag` first. If it is the
   tracked tool, guidance switches to "reached" instead of opening the tool's page.

| Cue | When |
|---|---|
| Forward | Tool within ±30° of where you face |
| Left / Right | Between 30° and 150° to that side |
| Backward | Behind you (beyond 150°) |
| Tool close | Within 3 m |
| You've reached the equipment | Within 1 m by AR, or the user taps the tool's RFID chip |

### Threading

Android calls NFC and permission callbacks on background threads. They never touch Unity objects;
they post to `MainThreadDispatcher`, which runs the work in `Update`.

## 2. Admin dashboard (`dashboard/`)

Vite + TypeScript with no UI framework. Small modules, one job each:

| File | Job |
|---|---|
| `src/main.ts` | Swaps login and dashboard on auth changes |
| `src/firebase.ts` | Firebase init and emulator switch |
| `src/auth/session.ts` | Sign in, role check (admin or technician only) |
| `src/equipment/equipment-repo.ts` | Live equipment list, history, notes, admin actions |
| `src/equipment/equipment-view.ts` | The table |
| `src/equipment/detail-view.ts` | The side panel |
| `src/users/users-view.ts` | User list (admins) |
| `src/lib/dom.ts` | `el()` helper; text only through `textContent` |

ESLint bans `innerHTML` and friends so Firestore data can never become markup.

## Design tokens

Both frontends use the same token names (`--gp-color-accent` and so on). See
[`../design/ui-style-guide.md`](../design/ui-style-guide.md).
