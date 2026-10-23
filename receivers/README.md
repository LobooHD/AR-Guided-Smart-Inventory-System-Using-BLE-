# Fixed receivers

Three or four ESP32 boards fixed in a room hear the tools' beacons and report how strongly, once
a second, to a small service on the laptop. The service works out where each tool is and writes
`toolPositions/{beaconId}` to Firestore; the dashboard and the phone read it. Why:
[ADR 0006](../docs/adr/0006-fixed-receivers-locate-tools.md).

```
esp32/      the receiver firmware (PlatformIO, Arduino framework, NimBLE)
service/    the locating service (Node, TypeScript)
```

## Setting a room up

1. **Name the receivers.** Copy `rooms.example.json` to `service/rooms.json` and give each
   receiver an id and a key of at least 16 random characters (different per receiver). The room's
   size and where the receivers are can be guessed here; they are set for real on the day (step 5).
2. **Fix the receivers** high up (above head height), one in each corner of the room, powered from
   any USB charger. Note which board is in which corner.
3. **Flash each receiver.** Copy `esp32/include/config.example.h` to `config.h`, set the Wi-Fi,
   the laptop's address, and that receiver's id and key, then `pio run -t upload` with the board on
   USB. `pio device monitor` shows it connecting and listening.
4. **Run the service.** In `service/`: `npm install`, then `DRY_RUN=1 npm start` to check the
   receivers are reporting (`http://localhost:8787/positions` lists what it hears). For real,
   `GOOGLE_APPLICATION_CREDENTIALS=<service account file> npm start`; the file must never be
   committed (`.gitignore` already refuses it).
5. **Lay the room out, in the room.** Open `http://localhost:8787/setup` on the laptop running
   the service (only that laptop can; the rest of the Wi-Fi gets a refusal). Measure the room
   with a tape, type its width and depth, and pick each board's corner as seen from the door.
   The live readings tell the boards apart: stand next to one holding a beacon and its bar
   climbs. Save: the service places tools with the new layout from the next second, writes it
   back to `rooms.json`, and the dashboard's plan redraws within a few seconds.
6. **Lay the marker down for the phone.** The app's AR arrow finds its bearings from the
   printed marker: print `docs/setup/gp-storage-marker-A4.pdf` at 100%, so the square measures
   180 mm. Put it flat on the floor in the room's front-left corner, the top of the print pointing into the room along the left wall; then the receivers'
   metres and the arrow's metres are the same. A marker that has to lie elsewhere is entered under
   "Marker" on the setup page (metres from that corner, and the degrees the top of the print is
   turned clockwise from "into the room"); it is saved as `marker: { x, z, heading }` in
   `rooms.json` and in the room's plan in Firestore, and the phone reads it from there.
7. **Calibrate the signal model** (20 minutes, every new room). Both numbers are under "Signal
   model" on the setup page, and the formula is distance = 10^((powerAt1m - rssi) / (10 x exponent)).
   - Hold a beacon, out in the open, 1 m from one board for a minute: that board's number on the
     setup page is `powerAt1m` (about -63 on 18 October).
   - Put the beacon at the room's centre for a minute and average the four readings: `exponent` =
     (`powerAt1m` - average) / (10 x log10(distance to a corner)); for a 3.9 x 6.5 m room that
     distance is 3.8 m, so divide by 5.8. Expect 1.5 to 3; open air is 2.
   - Check at two known spots for a minute each: `/positions` within 1.5 m, confidence 0.3 or better.
     Every fix hugging the walls means the boards hear less than the model expects: lower
     `powerAt1m` or raise `exponent`. Fixes bunching in the middle mean the opposite.

## What to expect

Positions within 1 to 3 m, updated every second, smoothed so a still tool stays still. The
service only writes to Firestore when a tool moved 0.2 m, its confidence changed, or a minute
passed, and at most every 2 s per tool, so a quiet room costs a handful of writes a minute. A
carried tool shows up 5 to 10 s behind: the 6 s median and the smoothing are what keep a still
tool still. Receivers that stop reporting are named in the service's log
once a minute.

## Security

- A report is only accepted from a receiver id in `rooms.json` with that receiver's key; all
  refusals get the same answer. Keys travel in plain HTTP on the workshop Wi-Fi, so keep the
  service on the LAN (don't forward the port) and treat the keys as that LAN's secret.
- The receivers never connect to beacons and never write to Firestore; only the service does,
  with a service account, and the rules allow no client to write `toolPositions`.
