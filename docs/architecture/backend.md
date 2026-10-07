# Backend architecture

There is no server of our own. The backend is **Firebase**: Authentication for accounts,
Cloud Firestore for data, Security Rules for every permission check, and (optionally)
Hosting for the dashboard. Why: [ADR 0001](../adr/0001-firebase-firestore-over-local-db.md).

## System view

```mermaid
flowchart LR
    subgraph Phone["Samsung phone"]
      U["Unity app"] --- N["gp-native.aar<br/>RFID (NFC) reader<br/>+ BLE beacon scanner"]
    end
    T1["RFID chip<br/>(on each tool)"] -. tap .-> N
    B1["BLE beacon<br/>(on each tool)"] -. "broadcast<br/>(listen only)" .-> N
    U -- "HTTPS (TLS)" --> FA["Firebase Auth"]
    U -- "HTTPS (TLS)<br/>offline cache on device" --> FS["Cloud Firestore<br/>+ Security Rules"]
    D["Admin dashboard<br/>(browser)"] -- HTTPS --> FA
    D -- HTTPS --> FS
    Seed["seed script<br/>(admin laptop)"] -- "Admin SDK<br/>service account" --> FS
```

This matches the PD3 network diagram: phone reads each tool's RFID chip over NFC, listens to each tool's Bluetooth beacon for how near it is ([ADR 0004](../adr/0004-ble-beacons-for-proximity.md)), talks to the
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
- Deploy dashboard: `npm run build` in `dashboard/`, then `npx firebase deploy --only hosting`.
  `firebase.json` adds a strict Content-Security-Policy and HSTS.
- Firestore indexes are in `firestore.indexes.json` and deploy with the rules.
