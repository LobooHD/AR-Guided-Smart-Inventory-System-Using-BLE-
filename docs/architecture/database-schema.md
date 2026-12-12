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
    EQUIPMENT ||--o| BEACON : "identified by"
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
| `phone` | string (optional, up to 32) | Registered phone number for the dashboard's call button: digits, spaces, `-`, `.`, brackets and one leading `+`; `""` or missing means none on file. Only admins set it |

Who can read profiles: everyone reads their own; technicians and admins read every profile;
employees read employees and technicians but never an admin (a list query from an employee must
filter `role in ["employee", "technician"]`, or the whole query is refused). Disabled accounts
read only themselves.

### `equipment/{equipmentId}`
One document per tool. Issued and available tools live in the same collection, which is
what lets the "All equipment" tab show both in one list.

| Field | Type | Notes |
|---|---|---|
| `name` | string (1 to 80, not blank) | "Pipe Wrench 24in" |
| `category` | string (≤ 60) | "Hand tool", "Instrument", ... |
| `serialNumber` | string (≤ 60) | |
| `beaconId` | string | The tool's iBeacon as `UUID:major:minor` (`9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:3`); `""` until a beacon is stuck on. `beacons/{beaconId}` points back here ([ADR 0005](../adr/0005-beacons-replace-rfid.md)) |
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

**Note kinds without a kind field.** A note whose condition differs from the note before it is
the note that changed the condition: to `damaged` it is a **damage report**, to `good` a
**repair**. A note that keeps the condition is a **general note** and changes nothing. That works
because a condition change is always saved with its note in one transaction (phone and dashboard),
so the dashboard labels old notes and the phone's notes the same way with no schema change.

**Borrowing sessions** are the `issue` and `return` logs: a tool's open session started at its
holder's latest `issue`. There is no separate sessions collection, so the phone app and the
dashboard can't disagree about who has what.

### `beacons/{beaconId}`
Reverse lookup so holding the phone to a tool is one document read, and so one beacon cannot
point at two tools. `beaconId` is the iBeacon id, `UUID:major:minor`. The tool it names must carry
this beacon. (Replaces `tags/{chipId}` from the RFID days.)

| Field | Type |
|---|---|
| `equipmentId` | string |

### `toolPositions/{beaconId}`

Where the fixed receivers last placed a tool ([ADR 0006](../adr/0006-fixed-receivers-locate-tools.md)),
keyed by the tool's beacon id so the service needs no lookup; readers join through `beacons/{beaconId}`.

| Field | Type | Notes |
|---|---|---|
| `room` | string | The room id from the service's `rooms.json` |
| `kind` | string | `"tool"` (beacon major 1) or `"person"` (major 2: a phone running the app, placed the same way) |
| `x`, `z` | number | Metres from the room's origin, the same frame as the room's AR marker |
| `confidence` | number | 0 to 1; under about 0.3 means "somewhere in the room" |
| `receivers` | number | How many receivers the estimate rests on |
| `residualMetres` | number | How far the receivers' distances disagree with the fix; big means the room needs calibrating |
| `at` | timestamp | Server time of the write |

Written only by the locating service (Admin SDK, service account); the rules let active users read
and nobody write. Written when a tool moved 0.2 m, its confidence changed by 0.1, or a minute
passed, at most every 2 s per tool, so a still tool costs one write a minute.

### `rooms/{roomId}`

The plan of a room with receivers, written by the locating service when it starts (from its
`rooms.json`, minus the receivers' keys), so the dashboard can draw the tools on it.

| Field | Type | Notes |
|---|---|---|
| `name` | string | |
| `bounds` | map | `minX`, `maxX`, `minZ`, `maxZ` in metres |
| `receivers` | array | `{ id, x, z }` per receiver |
| `updatedAt` | timestamp | |

Readable by active users, writable by nobody but the service.

### `locations/{locationId}`
Where a tool is kept, in metres from the AR image marker at the storage area entrance.
This is what the AR arrows point at.

| Field | Type | Notes |
|---|---|---|
| `name` | string | "Shelf A, row 2" |
| `zone` | string | "Workshop" |
| `position` | map `{x, y, z}` | Metres, marker space (y up), each within ±1000 |

### `aiStatus/assistant`

The AI assistant's heartbeat (ADR 0010). One document, written only by the assistant's own account
(fixed uid `ai-assistant`, which has no `users` profile and so can't issue, return or edit a tool).
That account reads only `equipment` and `locations`: it answers "where is this tool" with the name
of the tool's `locationId` place and never reads `toolPositions` or `rooms`.

| Field | Type | Notes |
|---|---|---|
| `state` | string | `ready`, `busy`, `degraded` (the service runs but the model does not answer) or `stopping` |
| `model` | string | model name, up to 80 characters |
| `version` | string | service version, up to 40 characters |
| `updatedAt` | timestamp | server time of the write |

Any active user reads it. Nobody else writes it, and nobody deletes it.

### `aiReferences/{equipmentId}`

What a tool looks like in good condition and what to do when it is not. One document per tool,
with the tool's id. Technicians and admins write it; every active person and the assistant read it.

| Field | Type | Notes |
|---|---|---|
| `photo` | bytes | JPEG of the tool in good condition, at most 700 KB |
| `instructions` | string | maintenance instructions shown with a check, up to 1000 characters |
| `updatedBy`, `updatedByName` | string | who set it |
| `updatedAt` | timestamp | server time of the write |

### `aiInspections/{inspectionId}`

One maintenance check of one tool. Three writers, each writing only its own part. Nothing here
changes the tool's `condition`; a technician does that as before. Checks are never deleted.

| Field | Type | Written by | Notes |
|---|---|---|---|
| `equipmentId` | string | the person | must be a real tool |
| `photo` | bytes | the person | JPEG, at most 700 KB |
| `requestedBy`, `requestedByName` | string | the person | |
| `createdAt` | timestamp | the person | server time |
| `state` | string | all | `pending`, then `checked`, then `reviewed` |
| `verdict` | string | the assistant | `good`, `attention` (a technician should look) or `unsure` |
| `aiSaw` | string | the assistant | what the model said it saw, up to 500 characters; often wrong in detail |
| `model` | string | the assistant | model name |
| `checkedAt` | timestamp | the assistant | server time |
| `note` | string | a technician | the note that stands, up to 500 characters, editable |
| `reviewedBy`, `reviewedByName`, `reviewedAt` | | a technician | |

Read by the person who asked, technicians, admins and the assistant.

### `aiChats/{uid}/messages/{messageId}`

One private chat per person. Only that person and the assistant read it; admins do not.

| Field | Type | Notes |
|---|---|---|
| `role` | string | `user` for a question, `assistant` for an answer |
| `text` | string | question up to 500 characters, answer up to 2000 |
| `replyTo` | string | answers only: the id of the question answered |
| `createdAt` | timestamp | server time of the write |

A person creates only questions in their own chat. The assistant creates only answers, with the id
`reply-<question id>`, so each question gets at most one answer and it must be a real question in
that chat. Messages are never edited or removed.

The assistant finds new questions with one collection-group query on `messages` by `createdAt`
(index override in `firestore.indexes.json`); the rules allow that query to the assistant only.

### `aiChats/{uid}/live/now`

What the assistant is doing for the question it is on, shown under the waiting question
([ADR 0011](../adr/0011-conversational-assistant-with-memory.md)). Written only by the assistant;
read by that person and the assistant.

| Field | Type | Notes |
|---|---|---|
| `replyTo` | string | the question it is working on |
| `step` | string (1 to 120) | "Looking up the Portable Power Drill" |
| `updatedAt` | timestamp | server time |

### `aiProfiles/{uid}`

How a person wants their assistant (ADR 0011). Written only by that person; read by them and the
assistant. Deleting it brings back the defaults.

| Field | Type | Notes |
|---|---|---|
| `callMe` | string (≤ 40) | what it calls them; `""` for none |
| `assistantName` | string (≤ 30) | default "Shelfinder" |
| `style` | `"friendly"` \| `"professional"` \| `"brief"` | |
| `length` | `"short"` \| `"normal"` \| `"detailed"` | |
| `language` | `"auto"` \| `"en"` \| `"ar"` | auto: the language of the message |
| `about` | string (≤ 500) | what it should know about them |
| `memoryOn` | bool | false: the assistant may not add facts or summaries (enforced by the rules) |
| `updatedAt` | timestamp | server time |

### `aiMemory/{uid}/facts/{factId}`

One thing the assistant remembers about a person. The person and the assistant read and delete
them; nobody edits one; admins can't read them.

| Field | Type | Notes |
|---|---|---|
| `text` | string (1 to 200) | one short sentence |
| `source` | `"you"` \| `"ai"` | "you" only from the person, "ai" only from the assistant |
| `createdAt` | timestamp | server time |

### `aiMemory/{uid}/episodes/{episodeId}`

A summary of one earlier conversation, written once by the assistant after a 30-minute pause
(id `s-<id of the conversation's last message>`). The person reads and deletes them.

| Field | Type | Notes |
|---|---|---|
| `summary` | string (1 to 600) | |
| `from`, `to` | timestamp | first and last message of that conversation, `from ≤ to` |
| `messages` | int (1 to 100) | |
| `createdAt` | timestamp | server time |

The assistant also reads `aiInspections` by `equipmentId` newest first (composite index in
`firestore.indexes.json`) to tell a tool's latest checks.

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
| details (name, category, serial, beacon, place) | admin | stamped by the caller with server time; a new beacon is linked in `beacons` in the same write; a new place exists |
| new tool | admin | starts `available` with nobody's name on it, at a place that exists, beacon linked (or empty) |
| retire (delete) a tool | admin | the tool is in storage |

### Other invariants the rules enforce

- **Notes match the tool.** A condition note's `condition` must equal the tool's condition after
  the write. To record "damaged", the tool is marked damaged in the same transaction (the phone
  and the dashboard both do this), so the badge and the latest note never disagree. Notes need
  an existing tool and real text, not just spaces.
- **Beacons and tools agree.** `beacons/{id}` may only point at a tool that carries that beacon,
  and a link can only be removed once no tool uses it. A beacon id is a UUID (uppercase, with
  dashes) and two numbers from 0 to 65535 without leading zeros, or empty on the tool.
- **No beacon left behind.** Changing or clearing a tool's `beaconId` must delete (or move) the
  old `beacons/{id}` link in the same write, and retiring a tool must delete its link, so an old
  beacon can never open a tool it no longer belongs to.
- **New tools have no history.** A tool is created with `lastLogId: ""`, so it can't arrive with
  a made-up log or borrow another tool's. Always give new tools fresh ids: a retired tool's notes
  and logs stay as evidence and would show under a new tool with the same id.
- **Server time and real authors.** `updatedAt`, `createdAt` and `at` are always the server's
  time; `updatedBy`, `userUid` and `authorUid` are always the caller.
- **Nobody locks themselves out.** Users never change their own role or `active` flag, admins
  included; another admin has to do it.
- **Sizes.** Names up to 80 characters, notes 1 to 500, categories and serials up to 60, emails
  up to 254 (no spaces, tabs or line breaks), badge numbers up to 32, and places within 1000 m
  of the marker.

## Queries and indexes

| Screen | Query | Index |
|---|---|---|
| All equipment | `equipment`, whole collection (sorted on the device, so a tool with a missing name still shows) | none |
| Equipment page notes | `conditionNotes` ordered by `createdAt desc`, limit 2 (phone) or 26 (dashboard: 25 shown, one more to tell what the last one was) | automatic |
| Phone held against a tool | `beacons/{id}` get, then `equipment/{id}` get | none |
| Dashboard history | `trackingLogs` where `equipmentId ==` ordered by `at desc`, limit 20 | composite, in `firestore.indexes.json` |
| Dashboard users board (technicians, admins) | `users`, whole collection | none |
| Borrowing session start (one per tool in use) | `trackingLogs` where `equipmentId ==` ordered by `at desc`, limit 10; the newest `issue` by the holder | same composite index |
| Damage report (one per damaged tool) | `conditionNotes` ordered by `createdAt desc`, limit 10 | automatic |

## Seed data

To add one tool to a database that already has data, use `npm run add-tool -- <equipment id>` in
`firebase/` (not the seed, which only runs on an empty project). It adds the tool from
`dummy-data.json` in storage with no history, creates its place if missing, and leaves anything
that already exists untouched.

[`firebase/seed/dummy-data.json`](../../firebase/seed/dummy-data.json) holds 5 users (one per
role, a second employee, and a switched-off account for testing lockouts), 4 places and the 5
dummy tools. Beacons are minors 1 to 5 under the project UUID, in the order the tools are
listed; swap them in `dummy-data.json` if the beacons end up on different tools.

The seed checks the file against the same limits as the rules before writing anything
(`seed/validate.ts`). Every document id it writes is fixed (`seed-*`), so running it again resets
the demo instead of duplicating notes and logs; `npm run seed:reset` also clears whatever people
did in the emulator since. Only tools someone has get a history entry (the `issue`).
