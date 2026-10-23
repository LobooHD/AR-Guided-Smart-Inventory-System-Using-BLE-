# ADR-0006: Fixed receivers in the room locate the tools

**Status:** Proposed, on trial with four ESP32-S3 boards (bought 22 October); accepted once a room places tools well enough to use
**Date:** 2026-10-22
**Deciders:** Salem and the GP team
**Builds on:** [ADR-0005](0005-beacons-replace-rfid.md). The beacons, the phone's scan, "Tools near
you", "close" and "reached" all stay as they are.

## Context

Since ADR-0005 the phone finds a tool from its beacon alone. Signal strength gives a good distance
(calibrated on 18 October: within half a metre out to 5 m), but a phone has one antenna and can't
tell which way a signal comes from. The AR arrow works around that: the user turns on the spot, the
body shades the phone from behind, and the app takes the heading where the signal peaked. Three
weeks of walks (9 to 22 October, about 40 turns in four rooms) settled what that can do:

- one turn lands within 15 to 20 degrees about two thirds of the time and far off the rest, because
  walls, mirrors and metal reflect the signal;
- the peak sits to one side of the beacon by an amount that depends on how the phone is held (42
  degrees in the right hand, about 8 with both hands), so the app now learns it;
- the AR camera loses its place in some rooms (six walks of nine on 22 October), and every turn
  made before that is then in the wrong place.

Salem's standard is that a worker can't be told how to hold the phone, which room to use or how
to turn, and the final presentation is in a room nobody can test in beforehand. The turn-based
arrow can't meet that: it is a guess made by the person holding the phone, and its ceiling is
the physics above. UWB tags (centimetre distance and direction on recent phones) were considered
and declined on 21 October; the beacons stay.

## Decision

**Receivers fixed in the room locate the tools; the phone stops guessing.**

1. **Three or four ESP32 boards** are fixed at known spots in a room (corners, high up). Each
   scans for the project's beacons, the same iBeacon packets the phone hears, and reports each
   beacon's signal strength over Wi-Fi about once a second.
2. **A locating service** on a laptop (later a small always-on computer) knows where each
   receiver is, turns the strengths into a position for each tool, smooths it over a few
   seconds, and writes it to Firestore: `equipment/{id}.lastSeen = {room, x, z, at, confidence}`.
3. **The dashboard** shows each tool on the room's plan. **The phone** points its arrow at the
   tool's last known position, the same way it points at a stored shelf today, once it knows
   where the room is (the marker by the door, ADR-0003's AR flow). "Close" and "reached" from the
   phone's own scan finish the last metre.
4. **The turn-based arrow stays** as the fallback for rooms without receivers, and the learned
   hold offset keeps improving it. The ESP32 code lives in `receivers/esp32/`, the service in
   `receivers/service/`.

Accuracy to expect: **1 to 3 m** from signal strength with four receivers, enough for "the far
bench by the window", and a position that updates every second or two with the worker doing
nothing. Signal strength indoors is noisy and metal distorts it, so each room gets a few minutes
of calibration (a beacon at known spots) and the service reports a confidence, not just a point.

### The upgrade: angles instead of strengths

The IN100 chip can add a Constant Tone Extension to its adverts. A receiver with an antenna
array (Silicon Labs' BG22 direction-finding kit, BG22-PK6022A, about $300 from DigiKey or
Mouser, delivered to Kuwait by courier) then measures the angle the signal arrives from, to about
5 degrees, and two of them place a tool within about half a metre. That slots into the same
service as another kind of receiver reporting an angle instead of a strength. Whether the
locator accepts the CTE from this chip's packet type is unverified; the fallback is Silicon
Labs' own tags on the tools. The kit is ordered in parallel and lands when it lands.

### As built (23 October)

The service writes `toolPositions/{beaconId}` and `rooms/{roomId}` rather than
`equipment/{id}.lastSeen`: keyed by beacon the service needs no lookup, and the rules let active
users read both and nobody write them, so no receiver role was needed. Writes go out when a tool
moved 0.2 m, its confidence changed or a minute passed, not every second. In receiver mode the
phone waits for the marker rather than falling back to the turn-based arrow; it falls back only
when the receivers have no fresh, usable fix.

## Options Considered

### Option A: keep improving the turn-based arrow
Everything learnable has been learned (delay, hold offset, map jumps, walk checks). What remains
is the room. Rejected as the main path; kept as the fallback.

### Option B: UWB tags
Centimetre distance and direction on the phone itself, no fixed installation. Declined by Salem on
21 October (new tags, few phones support it).

### Option C: fixed receivers by signal strength, antenna-array receivers as the upgrade (chosen)
**Pros:** nothing for the worker to do; works in any lighting and whatever the phone is doing;
cheap parts available in Kuwait; the array kit raises accuracy without changing the design.
**Cons:** a fixed installation per room with power and Wi-Fi; a laptop or small computer running;
1 to 3 m until the array receivers arrive; a room must be calibrated once.

## Consequences

- A new piece of infrastructure to install and keep running: receivers, their power, Wi-Fi, and
  the service. The dashboard needs a "Receivers" page (online, last report, battery if any).
- Positions are written by the service with its own service account, not by a user, so the
  Firestore rules get a receiver role that may write `lastSeen` and nothing else.
- Anyone on the Wi-Fi can see beacon ids in the receivers' reports; the service should accept
  reports only from known receivers (a shared key per receiver). Beacon ids were never secret
  (ADR-0005), but tool positions are, so the service's endpoint is not exposed beyond the LAN.
- The phone's AR flow needs the marker-by-the-door origin to point at a room position; without
  the marker it falls back to the turn-based arrow.
