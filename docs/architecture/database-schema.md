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
| `displayName` | string | Shown as "last user" and "holder" |
| `email` | string | Same as the Auth email |
| `employeeId` | string | Company badge number |
| `role` | `"admin"` \| `"technician"` \| `"employee"` | Users can never change their own role |
| `active` | bool | `false` locks the account out of every collection |
| `createdAt` | timestamp | |

### `equipment/{equipmentId}`
One document per tool. Issued and available tools live in the same collection, which is
what lets the "All equipment" tab show both in one list.

| Field | Type | Notes |
|---|---|---|
| `name` | string (≤ 80) | "Pipe Wrench 24in" |
| `category` | string | "Hand tool", "Instrument", ... |
| `serialNumber` | string | |
| `nfcTagId` | string | RFID (NFC) chip UID, uppercase hex, no separators (`04A1B2C3D4E580`) |
| `locationId` | string | Points at `locations/{id}` |
| `status` | `"available"` \| `"issued"` | Availability / issued status |
| `condition` | `"good"` \| `"damaged"` | Damaged tools cannot be issued |
| `holderUid` | string \| null | Who has it now. `null` when available |
| `holderName` | string \| null | Copied from the user so the list needs no extra read |
| `lastUserUid` | string \| null | Who issued it most recently |
| `lastUserName` | string \| null | |
| `lastLogId` | string | Id of the tracking log written in the same batch (see below) |
| `updatedAt` | timestamp | Must equal the server time of the write |
| `updatedBy` | string | uid of the writer |

### `equipment/{equipmentId}/conditionNotes/{noteId}`
The technician's messages about the tool's condition. Employees see the latest two.
Write-once: nobody can edit or delete a note.

| Field | Type | Notes |
|---|---|---|
| `authorUid` | string | Must be the writer |
| `authorName` | string | Must match the writer's profile |
| `condition` | `"good"` \| `"damaged"` | Condition at the time of the note |
| `message` | string (1 to 500) | |
| `createdAt` | timestamp | Server time |

### `tags/{tagId}`
Reverse lookup so a scan is one document read, and so one tag cannot point at two tools.
`tagId` is the chip UID hex.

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
| `position` | map `{x, y, z}` | Metres, marker space (y up) |

### `trackingLogs/{logId}`
Append-only history: every issue, return and condition change. Never edited or deleted.

| Field | Type | Notes |
|---|---|---|
| `equipmentId` | string | |
| `userUid` | string | Must be the writer |
| `userName` | string | |
| `action` | `"issue"` \| `"return"` \| `"condition"` | |
| `locationId` | string | |
| `at` | timestamp | Server time |

## How issue and return stay honest without a server

Issue, return and condition changes are a **batched write** of two documents:

1. a new `trackingLogs/{newId}` document, and
2. an update to `equipment/{id}` that sets `lastLogId = newId`.

The rules check both halves against each other with `getAfter()`: the equipment update is
only allowed if the matching log exists after the batch, and the log is only allowed if the
equipment update points at it. So nobody can change a tool's status without leaving a log,
and nobody can write fake logs on their own. Both happen in a transaction so two people
cannot issue the same tool at once (the second one sees `status == "issued"` and is refused).

| Transition | Who | Allowed when |
|---|---|---|
| available → issued | any active user, to themselves | condition is `good` |
| issued → available | the current holder | |
| condition change | technician or admin | |
| anything | admin | document still matches the schema |

## Queries and indexes

| Screen | Query | Index |
|---|---|---|
| All equipment | `equipment` ordered by `name` | automatic |
| Equipment page notes | `conditionNotes` ordered by `createdAt desc`, limit 2 | automatic |
| Scan | `tags/{uid}` get, then `equipment/{id}` get | none |
| Dashboard history | `trackingLogs` where `equipmentId ==` ordered by `at desc` | composite, in `firestore.indexes.json` |

## Seed data

[`firebase/seed/dummy-data.json`](../../firebase/seed/dummy-data.json) holds 4 users (one per
role plus a second employee) and the 5 dummy tools. Placeholder tag ids start with `TODO`
until you scan the real stickers.
