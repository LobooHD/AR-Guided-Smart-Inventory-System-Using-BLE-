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

## What the chip can and can't do (IN100 datasheet v1.3, config notes v1.04)

Read in October 2026; these shape the plan.

- **Burning is permanent.** The settings live in 512 bytes of one-time memory. "Run in RAM"
  is the only reversible way, which is why this guide never uses Burn. Burning also needs
  3.3 V on the chip's VDDQ pin, which the USB adapter supplies; the coin cell can't.
- **Battery life depends on the advertising interval.** The chip draws 13.8 mA while sending
  at +5 dBm and 0.6 µA asleep. A beacon sends about 1.5 ms per advert on three channels, so at
  100 ms the average is roughly 0.25 mA: about five weeks on a 220 mAh coin cell. At 500 ms
  it is months, at 1 s most of a year. Use 100 ms for tests and demos; for daily use, 300 to
  500 ms is the trade-off between battery and how fast the arrow reacts.
- **Transmit power is adjustable up to +5 dBm.** More power means more range, not better
  direction, and it moves the "held against it" line further out. Leave it as it is.
- **The antenna is on the board.** The chip wants a 50 Ω antenna covering 2.35 to 2.55 GHz;
  DFRobot's schematic shows one printed on the PCB (labelled E1), omni-directional. It can't be
  swapped, and a bigger one wouldn't help: a phone can't tell direction from signal strength
  however strong the signal is.
- **It can send a Constant Tone Extension (CTE).** That is the Bluetooth 5.1 direction-finding
  feature: a fixed receiver with several antennas (a "locator" board) can measure the angle
  the signal arrives from. A phone can't; its single antenna is why the app needs the turn.
  So locators are a possible future setup for a fixed workshop, without new beacons.
- **Sensors and triggers.** The chip can wake and advertise on a sensor or pin event rather
  than all the time. Not used now; a motion-triggered "tool picked up" is a possible later use.

## Where this goes next

The turn-based arrow is at its limit: about 15 to 20 degrees per turn after calibration, the
rest being the room's reflections, and two turns crossing to pin the tool within a metre. Two
ways to do better, both needing hardware:

1. **UWB tags on the tools** (preferred). Ultra-wideband gives distance to about 10 cm and a
   direction with no turning, using the UWB radio in recent phones (the Galaxy S23 Ultra has
   one). New tags, but no fixed installation, and the beacon code stays for other phones.
2. **Bluetooth locators in the room** using the beacons' CTE. No new tags, but antenna-array
   boards fixed in each room, power and network for them, and a server to turn angles into
   positions.
