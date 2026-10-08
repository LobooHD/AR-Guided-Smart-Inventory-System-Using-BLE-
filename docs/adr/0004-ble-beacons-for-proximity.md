# ADR-0004: A Bluetooth beacon per tool for "getting closer"

**Status:** Accepted; the "chips stay" part is superseded by [ADR-0005](0005-beacons-replace-rfid.md) (2026-10-08): beacons replace the chips.
**Date:** 2026-10-07, revised 2026-10-08 after testing beacon #1
**Deciders:** Salem and the GP team
**Supersedes:** the "no Bluetooth" part of [ADR-0002](0002-rfid-chips-only.md). The NFC chips stay.

## Context

ADR-0002 chose NFC chips only, which left the AR view with no live signal from the tool while
the user walks: guidance depends entirely on the stored position and on the printed marker
being seen. The original brief (2 October 2026) asked for "Bluetooth tracking from tag with AR",
and Salem has now bought a **DFRobot Fermion BLE Sensor Beacon pack (TEL0168, 5 beacons)**, one
per dummy tool.

What the beacon is ([DFRobot wiki](https://wiki.dfrobot.com/_SKU_TEL0168_Fermion_BLE_Sensor_Beacon)):

- InPlay IN100 chip, Bluetooth 5.3 LE, runs on a CR2032 coin cell (1.1 to 3.6 V).
- A broadcast-only beacon. Its format (iBeacon, Eddystone or custom), content and interval
  are set with DFRobot's PC tool over a 3.3 V USB-TTL adapter.
- **"Burn" writes the settings permanently and can't be undone.** Salem's rule: the beacons are
  never burned.
- **Tested 2026-10-08: a factory-fresh beacon broadcasts nothing.** nRF Connect showed no beacon
  at 10 cm. So each beacon is set up with **"Run in RAM"**, which loads settings into the
  beacon's memory only. It is lost when all power is removed, and is never permanent.
- The board has a power switch (diode D1 and transistor Q1 on the
  [schematic](https://dfimg.dfrobot.com/wiki/21801/TEL0168_fermion-in100-ble-sensor-beacon_schematics_V1.0.pdf)):
  while the adapter powers it, the coin cell is cut off; when the adapter is unplugged, the coin
  cell takes over. So a beacon set up in RAM keeps broadcasting on its battery.

## Decision

Keep the NFC chip on each tool **and** stick one beacon on each tool.

| Job | Done by |
|---|---|
| Identify a tool (scan to open its page) | NFC chip, unchanged |
| Point the way (left, right, forward, back) | AR arrows from the stored position, unchanged |
| "Getting closer" / "Tool close" | **Beacon signal strength** (new), alongside the AR distance |
| "You've reached the equipment" | NFC chip tap, or within 1 m by AR, unchanged |

How the phone uses the beacon:

- **Every beacon broadcasts iBeacon** with the project UUID `9DD3C467-8A71-4F61-9CCE-B5F011ACA86C`,
  major `1` (this storage room) and minor `1` to `5` (one per tool).
- **Read-only from the phone.** The phone only listens to advertisements. It never connects to
  a beacon or writes to it.
- **Identified by UUID + major + minor**, not by Bluetooth address. NanoBeacon Config gives every
  beacon the same default address (beacon #1 showed `06:05:04:03:02:01`), and iPhones hide
  addresses from apps, so the iBeacon numbers are the id that is unique and works on both.
- **Only watched beacons count.** The scan uses one filter per tool's iBeacon id; every other
  Bluetooth device is ignored and never stored.
- **Signal strength is smoothed, then bucketed**, never shown as metres: one wild reading is
  capped, then an exponential moving average; then `FAR`, `NEAR` or `CLOSE` with a 4 dB dead band
  so the cue doesn't flicker. The thresholds start at -80 and -65 dBm and are set per room from
  measurements at about 3 m and 1 m.
- Scanning runs only while the Tracking screen is open, in low-latency mode.

## Options Considered

### Option A: keep NFC only (ADR-0002)
No live signal; rejected now that the beacons are bought and the brief asked for Bluetooth.

### Option B: beacon only, drop the chips
**Cons:** signal strength can't tell two tools on the same shelf apart, and can't give a certain
"you are at the tool". Rejected: the chip tap stays the proof.

### Option C: identify beacons by Bluetooth address
**Pros:** works whatever the broadcast format.
**Cons:** every beacon set up with NanoBeacon Config's defaults has the same address, and
iPhones hide addresses. Tried first, rejected after testing beacon #1.

### Option E: "Burn" the settings permanently
**Pros:** survives battery changes.
**Cons:** can't be undone, and a mistake bricks the beacon. Rejected by Salem's rule; "Run in RAM"
is used instead.

### Option D: estimate metres from RSSI and trilaterate
**Cons:** indoor accuracy is ±1 to 3 m at best and needs several beacons per spot. Rejected; the
AR distance stays the number shown.

## Consequences

- **New permissions.** Bluetooth scan (Android 12+) and precise location, asked for when tracking
  starts, next to the camera. We don't declare "never for location", because Android then hides
  some beacon advertisements, and how near a tool is really is location. If the user says no, AR
  guidance still works without the "getting closer" hint.
- **New field.** Each tool gets a `beaconId` (`UUID:major:minor`)
  ([database schema](../architecture/database-schema.md#equipmentequipmentid)). The Firestore rules
  and seed must allow it before the phone can read it.
- **Battery changes need the PC.** Taking the coin cell out (with no adapter attached) wipes the
  RAM settings, so the beacon has to be set up again with the adapter, following
  [setup/ble-beacons.md](../setup/ble-beacons.md).
- **Spoofing.** Anyone can broadcast a copied iBeacon id. Accepted for the prototype: the beacon only
  drives a hint, never a status change. "Reached" still needs the chip or the AR distance.
- **Batteries.** CR2032 cells run out. A beacon not heard for 5 seconds is reported as lost and
  the app falls back to AR-only guidance.
