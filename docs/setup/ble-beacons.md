# Setting up the Bluetooth beacons

One DFRobot Fermion BLE Sensor Beacon (TEL0168) per tool, next to its NFC chip. Why:
[ADR 0004](../adr/0004-ble-beacons-for-proximity.md).

> **Never burn, flash or reprogram a beacon.** DFRobot's "Burn" is permanent. Everything below
> only listens to the beacons with a phone; nothing is ever written to them.

## What you need

- The 5 beacons and 5 CR2032 coin cells.
- The Samsung phone with a free BLE scanner app, for example **nRF Connect for Mobile**
  (Nordic Semiconductor) from the Play Store.
- A tape measure and a pen.

## 1. Power each beacon and check it broadcasts

1. Put a CR2032 in the first beacon, `+` side to VBAT as marked on the board. Keep the other
   four without batteries for now, so you know which one you are looking at.
2. Open nRF Connect, tap **Scan**, and hold the phone about 30 cm from the beacon.
3. Look for a new entry with a strong signal (around -40 to -55 dBm) that gets weaker when you
   move away. Write down its **address** (six pairs like `C8:47:8C:00:12:AB`), its name if it
   shows one, and the format nRF Connect detects (iBeacon, Eddystone, or plain).
4. Take the battery out, wait 10 seconds, put it back, and scan again. **The address must be the
   same.** If it changes every time, stop and tell the team: the app can't match it (see ADR 0004).
5. Write the address on a piece of tape on the beacon, then repeat for the other four.

If a beacon doesn't show up at all after a minute, try a fresh coin cell. If it still doesn't,
stop and tell the team instead of trying DFRobot's PC tool.

## 2. Pair each beacon with a tool

Stick each beacon on its tool next to the NFC chip, with the coin cell side facing out so it
can be changed. Fill in this table and send it to the team; the addresses go into
`firebase/seed/dummy-data.json` as each tool's `beaconAddress`.

| Tool | NFC chip UID | Beacon address |
|---|---|---|
| | | |
| | | |
| | | |
| | | |
| | | |

## 3. Measure the signal in the real room

The app splits signal strength into far, near and close. The starting lines are -80 dBm (near)
and -65 dBm (close), but walls, shelves and metal tools change that, so measure it once:

1. Put a tool with its beacon on its real shelf.
2. In nRF Connect, stand **1 m** away holding the phone at chest height, wait 10 seconds and write
   down the typical RSSI (ignore single jumps).
3. Do the same at **3 m**.
4. Repeat for two or three tools and send the numbers to the team. The close line goes a little
   below the 1 m number, and the near line a little below the 3 m number.
