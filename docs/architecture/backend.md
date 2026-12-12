# Backend architecture

There is no server of our own. The backend is **Firebase**: Authentication for accounts,
Cloud Firestore for data, Security Rules for every permission check, and (optionally)
Hosting for the dashboard. Why: [ADR 0001](../adr/0001-firebase-firestore-over-local-db.md).

## System view

```mermaid
flowchart LR
    subgraph Phone["Samsung phone"]
      U["Unity app"] --- N["gp-native.aar<br/>BLE beacon scanner<br/>+ phone's own beacon"]
    end
    B1["BLE beacon<br/>(on each tool)"] -. "iBeacon broadcast<br/>(listen only)" .-> N
    U -- "HTTPS (TLS)" --> FA["Firebase Auth"]
    U -- "HTTPS (TLS)<br/>offline cache on device" --> FS["Cloud Firestore<br/>+ Security Rules"]
    D["Admin dashboard<br/>(browser)"] -- HTTPS --> FA
    D -- HTTPS --> FS
    Seed["seed script<br/>(admin laptop)"] -- "Admin SDK<br/>service account" --> FS
    B1 -. "iBeacon broadcast" .-> R["Fixed receivers<br/>(ESP32, one per corner)"]
    N -. "iBeacon broadcast<br/>(major 2, a minor per phone)" .-> R
    R -- "HTTP on the room's Wi-Fi<br/>signal strength, once a second" --> L["Locating service<br/>(laptop)"]
    L -- "Admin SDK<br/>service account" --> FS
```

The fixed receivers and the locating service are [ADR 0006](../adr/0006-fixed-receivers-locate-tools.md):
they place each tool in its room from signal strength and write `toolPositions/{beaconId}`, which
the dashboard and the phone read. Code in `receivers/`.

This matches the PD3 network diagram: phone listens to each tool's Bluetooth beacon to find it and tell how near it is (the PD3 deck's "Smart Tag"; [ADR 0005](../adr/0005-beacons-replace-rfid.md)), talks to the
cloud over Wi-Fi or mobile data, and the admin laptop reviews data through the dashboard.

## Responsibilities

| Concern | Where it lives |
|---|---|
| Who you are | Firebase Auth (email + password) |
| What role you have | `users/{uid}.role`, written only by admins |
| What you may read and write | `firebase/firestore.rules` |
| Issue / return / condition change | Client transaction + rules that check the paired tracking log |
| History | `trackingLogs` (append-only) and `conditionNotes` (write-once) |
| Offline use | Firestore offline persistence in the Unity app |
| Test data | `firebase/seed` (emulator by default) |
| Where each tool is in its room | `receivers/service` writes `toolPositions`; only it may write them |

## Why no Cloud Functions yet

Functions need the paid Blaze plan. Everything we need so far can be checked in rules:
state transitions, who did it, that a log entry exists, field shapes and sizes. When we need
something rules cannot do (sending email, scheduled reports, aggregations), we add a
`functions/` folder and move issue/return there.

## Environments

| Environment | Used for | How |
|---|---|---|
| Emulator | Local dev, CI | `cd firebase && npm run emulators`, project id `demo-gp` (cannot reach real cloud) |
| Firebase project | Demo on real phones | Create in the console, download `google-services.json` (never commit it) |

## Operational notes

- Deploy rules: `npx firebase deploy --only firestore` from `firebase/` (after tests pass).
- Deploy dashboard: `npm run build` in `dashboard/`, then `npm run deploy:hosting -- --project <project>`
  from `firebase/` (it copies `dashboard/dist` to `firebase/hosting-dist/`, because the Firebase CLI
  refuses a hosting folder outside `firebase/`).
  `firebase.json` adds a strict Content-Security-Policy and HSTS. `connect-src` lists only the
  hosts the built dashboard calls (Firestore, Identity Toolkit, Secure Token); adding App Check,
  reCAPTCHA, Storage or Analytics means widening it. `/` and `/index.html` are `no-cache` so a
  browser never keeps an old page pointing at asset files a new release removed.
- Seeding a real project: `seed/target.ts` decides where the seed writes. Emulator mode always
  uses project `demo-gp` (an emulator variable left unset falls back to the default port, an
  empty or malformed one is refused). `SEED_ALLOW_PRODUCTION=1` refuses `--reset` and any
  emulator variable, and stops unless users, equipment, trackingLogs, beacons and locations are all empty, so it can only
  fill a brand-new project, never overwrite one in use.
- Firestore indexes are in `firestore.indexes.json` and deploy with the rules.
