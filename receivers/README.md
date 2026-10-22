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

1. **Measure the room.** Pick a corner as the origin, x along one wall, z along the other, in
   metres. Fix each receiver high up (above head height, a corner each) and measure its x and z.
2. **Fill in `service/rooms.json`** from `rooms.example.json`: the room's box, each receiver's id,
   position and a key of at least 16 random characters (different per receiver).
3. **Flash each receiver.** Copy `esp32/include/config.example.h` to `config.h`, set the Wi-Fi,
   the laptop's address, and that receiver's id and key, then `pio run -t upload` with the board on
   USB. `pio device monitor` shows it connecting and listening.
4. **Run the service.** In `service/`: `npm install`, then `DRY_RUN=1 npm start` to check the
   receivers are reporting (`http://localhost:8787/positions` lists what it hears). For real,
   `GOOGLE_APPLICATION_CREDENTIALS=<service account file> npm start`; the file must never be
   committed (`.gitignore` already refuses it).
5. **Calibrate once.** Put a beacon at three known spots for a minute each and compare
   `/positions` with the truth. If positions are all too far from the receivers, raise
   `powerAt1m` a few dB; if they bunch in the middle, lower `exponent` a little.

## What to expect

Positions within 1 to 3 m, updated every second, smoothed so a still tool stays still. The
service only writes to Firestore when a tool moved 30 cm or a minute passed, so a quiet room
costs a handful of writes a minute. Receivers that stop reporting are named in the service's log
once a minute.

## Security

- A report is only accepted from a receiver id in `rooms.json` with that receiver's key; all
  refusals get the same answer. Keys travel in plain HTTP on the workshop Wi-Fi, so keep the
  service on the LAN (don't forward the port) and treat the keys as that LAN's secret.
- The receivers never connect to beacons and never write to Firestore; only the service does,
  with a service account, and the rules allow no client to write `toolPositions`.
