# Database schema (Cloud Firestore)

The phone app and the dashboard both read and write this one Firestore database. The rules
that guard it live in [`firebase/firestore.rules`](../../firebase/firestore.rules) and are
tested in [`firebase/tests`](../../firebase/tests).

## Entity map

This keeps the five entities from the PD3 ER diagram (User, Item, Smart Tag, Location,
Tracking Log) and adds Condition Note for the technician messages.

```mermaid
erDiagram
    USER ||--o{ EQUIPMENT : "holds (holderUid)"
    USER ||--o{ TRACKING_LOG : "performs"
    USER ||--o{ CONDITION_NOTE : "writes (technician)"
    EQUIPMENT ||--|{ TAG : "identified by"
    EQUIPMENT }o--|| LOCATION : "stored at"
    EQUIPMENT ||--o{ TRACKING_LOG : "history"
    EQUIPMENT ||--o{ CONDITION_NOTE : "subcollection"
```

## Collections

### `users/{uid}`
`uid` is the Firebase Auth user id. Created only by an admin (or the seed script).

| Field | Type | Notes |
|---|---|---|
| `displayName` | string (1 to 80, not blank) | Shown as "last user" and "holder" |
| `email` | string (≤ 254, `x@y`) | Same as the Auth email |
| `employeeId` | string (1 to 32) | Company badge number |
| `role` | `"admin"` \| `"technician"` \| `"employee"` | Nobody changes their own role, admins included |
| `active` | bool | `false` locks the account out of every collection; nobody switches themselves off |
| `createdAt` | timestamp | Server time when created; never changes |

### `equipment/{equipmentId}`
One document per tool. Issued and available tools live in the same collection, which is
what lets the "All equipment" tab show both in one list.

| Field | Type | Notes |
|---|---|---|
| `name` | string (1 to 80, not blank) | "Pipe Wrench 24in" |
| `category` | string (≤ 60) | "Hand tool", "Instrument", ... |
| `serialNumber` | string (≤ 60) | |
| `nfcTagId` | string | RFID (NFC) chip UID, uppercase hex, no separators (`04A1B2C3D4E580`); `""` until a chip is stuck on. `tags/{nfcTagId}` points back here |
| `beaconId` | string | ([ADR 0004](../adr/0004-ble-beacons-for-proximity.md)) The tool's iBeacon as `UUID:major:minor` (`9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:3`); `""` until a beacon is stuck on. Only read by the phone while tracking |
| `locationId` | string | Points at an existing `locations/{id}` |
| `status` | `"available"` \| `"issued"` | Availability / issued status |
| `condition` | `"good"` \| `"damaged"` | Damaged tools cannot be issued |
| `holderUid` | string \| null | Who has it now. `null` when available |
| `holderName` | string \| null | Copied from the user so the list needs no extra read |
| `lastUserUid` | string \| null | Who had it before: set to the holder when the tool is returned, left alone when it is issued |
| `lastUserName` | string \| null | |
| `lastLogId` | string | Id of the tracking log written in the same transaction (see below); `""` for a tool with no history yet |
| `updatedAt` | timestamp | Must equal the server time of the write |
| `updatedBy` | string | uid of the writer (always the caller) |

### `equipment/{equipmentId}/conditionNotes/{noteId}`
The technician's messages about the tool's condition. Employees see the latest two.
Write-once: nobody can edit or delete a note.

| Field | Type | Notes |
|---|---|---|
| `authorUid` | string | Must be the writer |
| `authorName` | string | Must match the writer's profile |
| `condition` | `"good"` \| `"damaged"` | Must equal the tool's condition after the write |
| `message` | string (1 to 500, not blank) | |
| `createdAt` | timestamp | Server time |

### `tags/{tagId}`
Reverse lookup so a scan is one document read, and so one tag cannot point at two tools.
`tagId` is the chip UID: uppercase hex, 4 to 10 bytes. The tool it names must carry this chip.

| Field | Type |
|---|---|
| `kind` | `"nfc"` |
| `equipmentId` | string |

### `locations/{locationId}`
Where a tool is kept, in metres from the AR image marker at the storage area entrance.
This is what the AR arrows point at.

| Field | Type | Notes |
|---|---|---|
| `name` | string | "Shelf A, row 2" |
| `zone` | string | "Workshop" |
| `position` | map `{x, y, z}` | Metres, marker space (y up), each within ±1000 |

### `trackingLogs/{logId}`
Append-only history: every issue, return and condition change. Never edited or deleted.

| Field | Type | Notes |
|---|---|---|
| `equipmentId` | string | |
| `userUid` | string | Must be the writer |
| `userName` | string | |
| `action` | `"issue"` \| `"return"` \| `"condition"` | |
| `locationId` | string | Copied from the tool; the rules check it matches |
| `at` | timestamp | Server time |

## How issue and return stay honest without a server

Issue, return and condition changes are a **transaction** that writes two documents:

1. a new `trackingLogs/{newId}` document, and
2. an update to `equipment/{id}` that sets `lastLogId = newId`.

The rules check both halves against each other with `getAfter()`: the equipment update is
only allowed if the matching log exists after the write, and the log is only allowed if the
equipment update points at it. So nobody, admins included, can change a tool's status, holder
or condition without leaving a log, and nobody can write fake logs on their own. The log copies
the tool's `locationId`, so it can't carry made-up data. The transaction re-reads the tool, so
two people cannot issue the same tool at once (the second one sees `status == "issued"`).

The rules look at what changed and check only the one transition that fits (a status change is
an issue or a return, a condition change is a condition change, anything else is an admin edit).
Trying every transition in turn costs more than Firestore's 1000-expression budget per request;
`firebase/tests/budget.rules.test.ts` keeps it that way.

| Transition | Who | Allowed when |
|---|---|---|
| available → issued | any active user, to themselves | condition is `good`; log `issue` |
| issued → available | the current holder, or an admin ("take back") | log `return` |
| condition change | technician or admin | the condition really changes; log `condition` |
| details (name, category, serial, chip, beacon, place) | admin | stamped by the caller with server time; a new chip is linked in `tags` in the same write; a new place exists |
| new tool | admin | starts `available` with nobody's name on it, at a place that exists, chip linked (or empty) |
| retire (delete) a tool | admin | the tool is in storage |

### Other invariants the rules enforce

- **Notes match the tool.** A condition note's `condition` must equal the tool's condition after
  the write. To record "damaged", the tool is marked damaged in the same transaction (the phone
  and the dashboard both do this), so the badge and the latest note never disagree. Notes need
  an existing tool and real text, not just spaces.
- **Chips and tools agree.** `tags/{chip}` may only point at a tool that carries that chip, and a
  chip id is uppercase hex (4 to 10 bytes). A link can only be removed once no tool uses it.
- **Server time and real authors.** `updatedAt`, `createdAt` and `at` are always the server's
  time; `updatedBy`, `userUid` and `authorUid` are always the caller.
- **Nobody locks themselves out.** Users never change their own role or `active` flag, admins
  included; another admin has to do it.
- **Beacon ids.** A UUID (uppercase, with dashes) and two numbers from 0 to 65535 without leading zeros, or empty. Unlike chips, no reverse
  lookup is needed: the phone only ever asks "how near is *this* tool's beacon", never "which tool is this beacon". So the rules don't stop one beacon id going on two tools; the seed
  check does, and the admin is trusted with the rest.
- **Sizes.** Names up to 80 characters, notes 1 to 500, categories and serials up to 60, emails
  up to 254, badge numbers up to 32, and places within 1000 m of the marker.

## Queries and indexes

| Screen | Query | Index |
|---|---|---|
| All equipment | `equipment`, whole collection (sorted on the device, so a tool with a missing name still shows) | none |
| Equipment page notes | `conditionNotes` ordered by `createdAt desc`, limit 2 (phone) or 5 (dashboard) | automatic |
| Scan | `tags/{uid}` get, then `equipment/{id}` get | none |
| Dashboard history | `trackingLogs` where `equipmentId ==` ordered by `at desc`, limit 20 | composite, in `firestore.indexes.json` |
| Dashboard users (admins) | `users`, whole collection | none |

## Seed data

[`firebase/seed/dummy-data.json`](../../firebase/seed/dummy-data.json) holds 5 users (one per
role, a second employee, and a switched-off account for testing lockouts), 4 places and the 5
dummy tools. Placeholder tag ids start with `TODO` until you scan the real stickers. Beacons
are minors 1 to 5 under the project UUID, in the order the tools are listed; swap them in
`dummy-data.json` if the beacons end up on different tools.

The seed checks the file against the same limits as the rules before writing anything
(`seed/validate.ts`). Every document id it writes is fixed (`seed-*`), so running it again resets
the demo instead of duplicating notes and logs; `npm run seed:reset` also clears whatever people
did in the emulator since. Only tools someone has get a history entry (the `issue`).
