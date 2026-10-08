# ADR-0005: Bluetooth beacons replace the RFID chips

**Status:** Accepted
**Date:** 2026-10-08
**Deciders:** Salem and the GP team
**Supersedes:** [ADR-0002](0002-rfid-chips-only.md) entirely, and the "chips stay" part of
[ADR-0004](0004-ble-beacons-for-proximity.md). How the beacons are set up and read stays as in ADR-0004.

## Context

ADR-0004 added a Bluetooth beacon to each tool next to its NFC chip: the chip identified the tool
and confirmed "reached", the beacon gave "getting closer". Salem has dropped the chips: an NFC chip
only answers from a few centimetres, which gives the app nothing to work with while the user walks
to a tool. One tag per tool is also simpler to stick on, label and keep track of.

## Decision

Each tool carries **one DFRobot beacon and no chip**. Everything the chip did, the beacon now does:

| Job | Before (chip) | Now (beacon) |
|---|---|---|
| Identify a tool | Tap its chip | Its iBeacon id (`UUID:major:minor`), looked up in `beacons/{id}` |
| Open a tool's page | Tap its chip anywhere in the app | Hold the phone against the tool, or pick it from **Tools near you** |
| "Tool close" | AR distance under 3 m | AR distance under 3 m, or the beacon reads `CLOSE` |
| "You've reached the equipment" | Chip tap, or AR under 1 m | Beacon reads `IMMEDIATE` (phone held right next to it), or AR under 1 m |

- The plugin scans for **every beacon with the project UUID** (one filter on the UUID), not a
  watch list, so the app can list what is nearby. Other Bluetooth devices are still ignored.
- A fourth step, `IMMEDIATE`, sits above `CLOSE` for "phone held against the tool". It starts at
  -48 dBm (beacon #1 read -37 dBm at 10 cm and -59 dBm at 1 m) and is tuned in the real room.
- Holding the phone to a tool opens its page the same way a chip tap did, with the same 2-second
  guard against opening it twice.
- `beacons/{beaconId}` replaces `tags/{chipId}` with the same rules: the beacon link and the tool
  must point at each other, so one beacon can't open two tools.
- Scanning runs while the app is open and someone is signed in (the chip reader did the same), and
  stops in the background. Bluetooth and location are asked for after sign-in.

## Options Considered

### Option A: keep the chips next to the beacons (ADR-0004)
Two tags per tool, and the chip only helps once the user is already at the tool. Rejected by Salem.

### Option B: beacons only (chosen)
**Pros:** one tag per tool, a signal from across the room, the same tag finds, opens and confirms a tool.
**Cons:** "held against the tool" from signal strength is less certain than a chip tap: a tool on the
next shelf can read nearly as strong, so the AR distance and the per-room thresholds matter more.
Each battery change needs the beacon set up again ("Run in RAM", ADR-0004).

## Consequences

- No NFC permission or feature in the app; the NFC code, `TagId` and `tags/` are removed.
- **"Reached" and "open by holding" can be fooled** by copying a beacon's broadcast. Accepted for the
  prototype: both only show information; issuing, returning and condition changes still need the
  signed-in user to press a button, and the rules check who they are.
- Without Bluetooth permission the app still works: the equipment list and AR arrows don't need it,
  only "Tools near you", opening by holding and the beacon cues do.
