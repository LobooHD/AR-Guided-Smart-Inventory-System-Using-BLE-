# Setting up the Bluetooth beacons

One DFRobot Fermion BLE Sensor Beacon (TEL0168) per tool; there are no RFID chips any more. Why:
[ADR 0004](../adr/0004-ble-beacons-for-proximity.md) and [ADR 0005](../adr/0005-beacons-replace-rfid.md).

> **Never click "Burn/Program".** It is permanent and can brick the beacon. We only ever use
> **"Run in RAM"**, which the beacon forgets when all its power is removed.

A beacon straight out of the box broadcasts nothing, so each one is set up once with
NanoBeacon Config and then moved to its coin cell. It has to be set up again after every
battery change.

## What you need

- The beacons and CR2032 coin cells.
- A **3.3 V** USB-TTL adapter. Check it is 3.3 V: many adapters put 5 V on the red wire, and the
  beacon takes at most 3.6 V.
- A Windows PC with InPlay's **NanoBeacon Config Tool**.
- The Samsung phone with **nRF Connect for Mobile** (Nordic Semiconductor) from the Play Store.

## The numbers each beacon gets

| Field | Value |
|---|---|
| Data format | iBeacon |
| UUID | `9DD3C4678A714F619CCEB5F011ACA86C` (the tool won't take dashes). The same on every beacon |
| Major | `0001` (this storage room) |
| Minor | `0001` to `0005`, one per tool. Write it on a piece of tape on the beacon |
| Measured TX power | `-59` (or `C5` if the tool wants hex) |
| Everything else | Leave the defaults, including the crystal (XO) settings |

## 1. Load the settings ("Run in RAM")

1. **Take the coin cell out**, so the adapter is the only power.
2. Wire the adapter: black to **GND**, red to **VCC**, green (adapter TX) to **IO0 (RX)**, white
   (adapter RX) to **IO1 (TX)**. TX and RX cross over on purpose. Plug it into the PC.
3. In NanoBeacon Config, in the **UART** box at the top right: **Probe**, pick the COM port,
   **Connect**.
4. **Application Settings → Advertising**, **Edit** advertising set #1, and fill in the table above.
5. Click **Run in RAM**. A reminder about the crystal (XO) settings pops up; click **OK**.
6. In nRF Connect (filters cleared, sorted by RSSI), the beacon shows at the top as
   **N/A (iBeacon)** at about -59 dBm with the phone close. Tap it and check the UUID, major
   and minor.

The Bluetooth address it shows (`06:05:04:03:02:01`) is the tool's default and is the same on
every beacon. That's expected: the app goes by the iBeacon numbers, not the address.

To run "Run in RAM" a second time, first remove all power (adapter and coin cell), otherwise the
beacon won't work properly.

## 2. Move it to the battery without losing the settings

The board switches power by itself: while the adapter powers it, the coin cell is cut off, and
when the adapter goes, the coin cell takes over.

1. With the adapter still plugged in, **put the CR2032 in**, `+` facing the `+` on the board.
2. **Unplug the adapter wires** from the beacon.
3. Check in nRF Connect that it is still broadcasting.

## 3. Pair it with a tool

Stick the beacon on its tool, with the coin cell reachable. Fill in this
table and send it to the team; it goes into `firebase/seed/dummy-data.json` as each tool's
`beaconId`.

| Tool | Beacon minor |
|---|---|
| | 1 |
| | 2 |
| | 3 |
| | 4 |
| | 5 |

## 4. Measure the signal in the real room

The app splits signal strength into far, near, close and "held against it". The starting
lines are -80 dBm (near), -65 dBm (close) and -48 dBm (held against it, which opens the tool's
page and means "reached"). Walls, shelves and metal tools change that, so measure it once:

1. Put a tool with its beacon on its real shelf.
2. In nRF Connect, hold the phone **10 cm** from the beacon, wait 10 seconds and write down the
   typical RSSI (ignore single jumps).
3. Do the same standing **1 m** and **3 m** away, phone at chest height.
4. Also note the RSSI of the **next tool on the same shelf** while holding the phone against the
   first one. "Held against it" must sit between the two, or the wrong tool could open.
5. Repeat for two or three tools and send the numbers to the team.

## Changing a battery

Taking the coin cell out wipes the settings. Do step 1 and step 2 again with the same minor.
