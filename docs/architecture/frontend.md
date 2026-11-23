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
    App --> AR["GP.AR<br/>camera view: AR Foundation, pin, arrow"]
    UI --> Core["GP.Core<br/>domain, rules, guidance math<br/>(no UnityEngine)"]
    AR --> Core
    Infra --> Core
    FB --> Core
```

| Assembly | Owns | Must not |
|---|---|---|
| `GP.Core` | Domain models, service interfaces, `EquipmentPolicy`, `SessionStartup`, `DirectionResolver`, `CueStabilizer`, `BeaconCue`, `BeaconId`, `NearbyBeacons`, `PhoneTrack`, and `GP.Core.Ar` (ADR 0008: lining the room up with the camera by walking, `WalkAligner`, `ClockOffset`, `PoseHistory`, `RigidFit2D`; and what the camera view shows, `ArFinderSession`, `ArFinderText`, `ToolPin`, `WalkTraceWriter`) | Reference UnityEngine or Firebase |
| `GP.Infrastructure` | Android BLE beacon scanner wrapper, permission prompts, PlayerPrefs, main-thread dispatcher, demo data | Know about screens |
| `GP.Firebase` | Firebase Auth and Firestore implementations | Leak Firebase types past its interfaces |
| `GP.AR` | The camera view's Unity side (ADR 0008): switches the AR session on and off, hands the camera's pose to `GP.Core.Ar` every frame, draws the pin and the arrow, notices a re-placed camera map | Decide anything: what to show comes from `ArFinderSession` in `GP.Core` |
| `GP.UI` | Router, screens, list binder, badges | Touch AR Foundation or Firebase |
| `GP.App` | Wiring everything together | Contain business logic |

`GP.Firebase` only compiles when the Firebase Unity SDK is installed (it uses a version
define). Without it the Editor runs on the in-memory demo backend, so UI work never waits
on backend setup.

### Screens

One `UIDocument`, one `ScreenRouter`. Each screen is a UXML layout plus a small controller.

| Screen | Layout | Controller | What it does |
|---|---|---|---|
| Login | `Login.uxml` | `LoginScreen` | Email, password, "Keep me signed in" |
| Home | `Home.uxml` | `HomeScreen` | Greeting, role, four number tiles that open the tool list on that group, Tools you have, Tools near you, Sign out (asks first) |
| Tools tab | `EquipmentList.uxml` | `EquipmentListScreen` | Every tool in one list, search, four groups (All, In use, Available, Damaged) |
| Tool page | `EquipmentDetail.uxml` | `EquipmentDetailScreen` (loads, follows, acts) + `EquipmentDetailView` (draws) + `NoteEditor` | Status, holder, where it is kept, last 2 notes, one main button (Borrow or Return) or the reason there is none, note editor for technicians |
| Find tab | `Tracking.uxml` | `TrackingScreen` + `FinderRoomCard` + `TrackingText` | Pick any tool with a beacon or a storage spot; the room map with the tool's dot from the fixed receivers, and how close the phone is to the tool's beacon (a word and a rough distance) for the last metre. "Find with camera" opens the camera view where there are receivers and the phone can run it |
| Camera view | `ArFinder.uxml` | `ArFinderScreen` | The camera picture with the pin and the arrow in it; over it what to do in words, the beacon's signal, "Open this tool" once reached, and the way back to the room map (ADR 0008). No tab bar |

A bottom tab bar (`TabBar.uxml`) links Home, Tools and Find.

What the screens say is written for someone who has never heard of a beacon: the tool has a "tag",
statuses are In use, Available and Damaged everywhere, and no id, signal strength or error code
reaches the screen. Every failed, empty or refused state says what happened and has a button that
leads on (Try again, Show all tools, Allow Bluetooth, Open phone settings); see the rules in
[UI style guide](../design/ui-style-guide.md).

The Android Back button goes through `ScreenRouter.GoBack` and each screen's `OnBack`: the camera
view goes back to the tool's room map, Tracking steps from the finder to the picker, other
screens go to the previous one, and at Home or Login the app goes to the background. The equipment page follows the live list, so a tool issued,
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

### Camera view (ADR 0008)

Written against the AR Foundation 6.6.2 sources; compiled in Unity 6000.3.0f1 with no errors
or warnings on 2026-11-17, where the scene was rebuilt with the AR objects. UNVERIFIED on a
phone: not yet run on a phone or in a room.

1. "Find with camera" on a tool's room map opens `ArFinderScreen`, which calls
   `IArFinder.Begin(beaconId)` and from then on only reads `IArFinder.State` ten times a second
   and words it with `ArFinderText`. Leaving the screen calls `End()`.
2. `ArFinderController` (`GP.AR`, on the always-active App object) is that `IArFinder`. It asks
   for the camera, switches the AR objects on (they are saved switched off, so AR costs nothing
   until a search), and every frame pushes the camera's place on the floor and its facing into
   `ArFinderSession` (`GP.Core.Ar`).
3. `ArFinderSession` watches where the receivers place the tool and this phone, lines the room
   up with the camera as the user walks (`WalkAligner`), and says what to draw: nothing yet and
   why, or a pin with a circle that most likely holds the tool (ADR 0009), how far and to which side.
4. `PinView` draws the pin (a beam on the spot with a small arrow hovering over it, and a ring
   on the floor as wide as the pin's circle); `GuideArrowView` draws the arrow that floats ahead
   of the camera, until the last metre before the pin, and turns to the pin's bearing along the floor (`FloorFacing.BearingDegrees`,
   the same figure the words use). Its glow and beat follow how strongly the phone itself hears
   the tool's beacon.
5. ARCore re-places its map without saying so. `MapJumpWatch` drops anchors along the walk
   (`ARAnchorManager.TryAddAnchorAsync`; an `ARAnchor` component added by hand is mishandled by
   AR Foundation 6.6.2) and watches them: one that moves by more than 0.3 m or 5° starts the line-up again, as does coming
   back from the background. If ARCore refuses the anchors three times running, the search goes
   on without them and the walk's record says so.
6. While the camera view is open, `BeaconCoordinator` doesn't open a tool's page on a hold: the
   view says "You've reached it" and offers "Open this tool".
7. On a development build (the test APK) every search is written to
   `Android/data/com.gp.maintenancear/files/walks/walk-<date>-<time>.csv` (`WalkTraceWriter`),
   to be played back through the alignment in a test.

| Shown | When |
|---|---|
| Lining up the room | The camera runs; the walk so far doesn't give the room's turn yet |
| A pin and "About N m to the circle" | The circle is at least 2 m in radius around a pin the receivers placed (ADR 0009), and N counts to its line. The line-up is likely within 1.2 m at the tool, or, from further away, within three quarters of the way to where the pin would stand (2.5 m at most; the way is counted short by that likely error). A pin that is up stays up until the line-up is worse than 3.2 m |
| "Look around here" (`Close`) | Inside the pin's circle (until 0.5 m outside it again), or, for a pin the receivers placed, the phone heard the tool's beacon at -54 dBm or louder in the last 2 s, and from then on at -58 or louder (the plugin's own `CLOSE` reads from 3 m away in a real room). No side hint |
| The arrow | Outside the circle it points at the circle; inside, at its middle ("the best guess") until the phone is within 1 m of it (0.5 m for a spot the phone touched), and again from 0.5 m further out (`PinReach`). None while the tool is heard loudly from outside a circle the receivers placed, and none once it is reached. A pin that moves by more than 0.5 m between two looks is a new circle: nothing is remembered from the old one. Within that last metre of a pin the receivers placed, the pin's small arrow goes and its beam fades |
| The meter's words | "Not heard", "Weak", "Strong: within a few steps" (the -54 / -58 dBm rule above) and "Right here" (reached). Never metres in this view: the same reading came from 0.5 m and from 2 m in different searches |
| You've reached it | The phone is held against the tool's beacon (`IMMEDIATE`), camera or no camera; it stays for 3 s after the reading drops, so the button doesn't flicker |
| The pin where the phone touched the tool | The reading has been `IMMEDIATE` for a second: the camera's spot then (the last one it saw, if the tool covers the lens) is the pin, with the smallest circle. It is let go when the receivers place the tool in another room or 3 m from where they did at the touch |
| "The circle is to your left / right / behind you" | While the arrow leads, the pin is outside the camera's view (more than 25° to a side; behind past 135°) |
| Lining up, and why not yet | The walk is too short still; the receivers haven't sent this phone's track for 10 s; the camera can't tell where it is (lost for 0.4 s or more, or never found its place in 5 s) |
| No pin, and why | The receivers' place for the tool can't carry one: not placed, stale, in another room, or unreadable. A low confidence is not a reason (ADR 0009, point 6): the circle already says how far to trust the pin |
| Camera not allowed, not available | A sentence and the way back to the room map. The beacon's signal, and "You've reached it", still work |

Every threshold above is in `ArFinderTuning` (`GP.Core.Ar`), all of them first guesses to be
set from the recorded walks. Held against the tool, the phone's lens is covered and the camera
loses its place; that loss doesn't undo the line-up. A camera that stops and starts again, a
gap of frames with a move no walk explains, and the app coming back from the background all
start the line-up again. A pose that isn't a number counts as a frame without tracking.

ARCore and its depth feature are set to Optional (`Assets/XR/Settings/ARCoreSettings.asset`), so
the app installs on a phone without them and runs on the room map there.

The scene's AR objects come from `GP > Build Main Scene` (`MainSceneBuilder`). A scene built
before the camera view was added has none: the app says so in the log and runs on the room map
alone (`NullArFinder`).

### Threading

Android calls beacon and permission callbacks off Unity's main thread. They never touch Unity objects;
they post to `MainThreadDispatcher`, which runs the work in `Update`.

## 2. Admin dashboard (`dashboard/`)

Vite + TypeScript with no UI framework. Small modules, one job each. Logic that decides
something (config, permissions, search, mapping, session ordering) lives in pure modules with
unit tests; the views only draw and wire events.

| File | Job |
|---|---|
| `src/main.ts` | Checks the config, then swaps sign-in, loading, problem and dashboard views as the session changes. Setup problems and start-up crashes show one plain page; the details go to the console |
| `src/config.ts` | Reads `.env.local`; refuses an emulator build anywhere but localhost; says what is missing, for the developer console only |
| `src/firebase.ts` | Starts Firebase (email/password Auth only) and the emulator switch |
| `src/auth/session.ts` | Who is signed in, kept live: watches the user's profile, so being switched off or demoted takes effect at once. A missing profile only counts when the server says so; an answer from the cache shows "Can't connect right now" and recovers by itself. Firebase is injected, so ordering races are unit tested |
| `src/auth/firebase-session.ts` | Firebase side of sign-in; "Keep me signed in" picks the persistence |
| `src/auth/profile.ts` | Who may use the dashboard (active admin or technician) and the message when not |
| `src/auth/idle-timer.ts` | Signs shared-computer sessions out after 30 idle minutes, with a heads-up two minutes before |
| `src/auth/login-view.ts`, `login-policy.ts` | The sign-in form: a message under each field, and the password is only cleared when it was wrong (never after a lost connection) |
| `src/app/app-shell.ts`, `sidebar.ts`, `search-box.ts` | The signed-in layout: labelled navigation (Home, Tools, People, Find, Settings; a bottom bar on phones), one search box, the account with Sign out, banners, and the page the address names. Sets the browser tab title per page |
| `src/app/router.ts` | Which page is open, kept in the address (`#/equipment?tab=idle&tool=eq-1`); old `#tool=` links still work, and an old `tab=offline` link opens All. `leavesView()` says whether a move takes away the page or the open tool |
| `src/app/live-data.ts`, `live-lookups.ts`, `keyed-listeners.ts` | One set of live listeners per session: tools, places, the accounts this person may see, when each borrowed tool's session started, who reported each damaged tool. Reports when the database can't be reached (answers only from the cache), when lookups, places or room plans failed, and treats an empty cache-only answer as still loading |
| `src/app/ui.ts`, `banners.ts`, `status-screens.ts` | Shared blocks (badges, avatars, empty, loading and error states; a spinner gains a second line after ten seconds); `shellProblem()` picks the one banner to show (list stopped, lookups or places failed, connection lost, with "Try again"); the idle heads-up; loading and problem pages |
| `src/app/confirm-dialog.ts`, `unsaved.ts` | The check that finds unsaved text, and the question asked (a `<dialog>`) before a half-typed note or phone number is lost: "Leave this page?" for a link, a Home tile or the browser's Back button, "Close this tool?" when another tool is opened or the panel is closed, "Sign out?"; closing the tab asks too. The People page asks "Drop this change?" before one phone form replaces another |
| `src/dashboard/overview-page.ts`, `overview-lists.ts` | Home: four numbers (All tools, In use, Available, Needs repair), the five tools out longest and the five newest damage reports, each with "See all" |
| `src/equipment/equipment-status.ts` | **The** status rules and their one set of names: All, In use (borrowed), Available (in storage and working), Needs repair (damaged). The tab ids in links stay `active`, `idle`, `maintenance`. Offline is kept in the rules but not shown until something records it. Counts and search. Every page uses it |
| `src/equipment/maintenance.ts` | Tells general notes from damage reports and repairs, finds the damage report, and when a borrowing session started, all from stored notes and logs |
| `src/equipment/equipment-page.ts`, `equipment-badges.ts` | Tools: tabs with counts, a card per tool (name, one badge, one line of context), the tool panel (a full-screen sheet with "Back to list" under 1100 px) |
| `src/equipment/equipment-repo.ts` | Live equipment, places, history and notes; take back, condition change with its note, add note (all transactions) |
| `src/equipment/equipment-policy.ts` | Which actions a person sees (mirrors the rules), their wording, and the note check. Add an action here |
| `src/equipment/equipment-mapper.ts` | Firestore documents to types, defensively; how a storage place and a tracking tag are worded (never a raw id) |
| `src/equipment/detail-panel.ts`, `detail-summary.ts`, `detail-records.ts`, `action-form.ts` | The tool panel, updated in place: who has it and for how long, the facts, the actions, notes and history; confirm and note forms. A typed note is never lost: it stays after a failed save and moves into "Add note" if someone else changed the tool first |
| `src/users/users-page.ts`, `user-card.ts`, `phone-form.ts`, `user-mapper.ts`, `users-repo.ts` | People board (Workers, then Technicians, then Admins), who has which tool with a timer each, Call, admins add, edit or remove phone numbers (removing asks first) |
| `src/tracking/tracking-page.ts`, `positions-section.ts`, `tags-section.ts`, `room-plan.ts`, `position-text.ts` | Find a tool: each room drawn from above with its tools (and the same as a table), three steps for finding one with the phone app, and each tool's tag and storage place. No scanning in the browser |
| `src/settings/settings-page.ts` | The account, how this browser keeps the person signed in, sign out |
| `src/lib/clock.ts` | Session timers: worked out from the stored start every second, so a refresh can't reset them |
| `src/lib/icons.ts` | Line icons built as SVG elements (never parsed from text) |
| `src/lib/schema.ts` | Collection names, allowed values and limits (mirror of the rules) |
| `src/lib/dom.ts` | `el()` helper: text only through text nodes, unsafe attributes refused |
| `src/lib/errors.ts` | Firebase errors to plain sentences: what happened and what to do next, with no setup words |

ESLint bans `innerHTML`, `document.write`, `eval` and friends so Firestore data can never become
markup or code. Adding a page means a `createXPage(ctx)` returning `{ element, update, destroy }`,
a case in `app-shell.ts` and a sidebar entry. Pages read from `live-data.ts` instead of opening
their own listeners, so every page shows the same numbers.

## Design tokens

The phone app and the dashboard share one look: near-black background, lighter rounded cards, white
for the selected tab, lime for the main action. Only the sizes differ (touch targets on the phone). See [`../design/ui-style-guide.md`](../design/ui-style-guide.md).
