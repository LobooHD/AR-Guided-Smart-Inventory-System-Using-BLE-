# Fixed receivers

Three or four ESP32 boards fixed in a room hear the tools' beacons and report how strongly, once
a second, to a small service on the laptop. The service works out where each tool is and writes
`toolPositions/{beaconId}` to Firestore; the dashboard and the phone draw it on the room's plan. Why:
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
   USB. `pio device monitor` shows it connecting and listening. The laptop's address is only a
   fallback: the service announces itself on the Wi-Fi every two seconds (UDP broadcast, port
   8788) and the boards report to whoever announced, so a new address from the hotspot or router
   needs no reflash ("service: heard at ..." then "service: reporting to ..." in the monitor; a
board waits up to 3 s after joining for an announcement before falling back). A Wi-Fi that drops broadcasts falls
   back to `SERVICE_URL`; `DISCOVERY=0` on the service or `SERVICE_DISCOVERY 0` in `config.h`
   turns it off. A board stays with a service that answers and only moves after three failed
   reports. `DRY_RUN=1` doesn't announce (add `DISCOVERY=1` to test discovery), so a test run on
   another computer can't take the boards from the real one; still, run only one service per
   Wi-Fi. The pure parts of the firmware have a host test:
   `g++ -std=c++17 -Isrc host-test/discovery_test.cpp src/discovery.cpp && ./a.out` in `esp32/`.
4. **Run the service.** In `service/`: `npm install`, then `DRY_RUN=1 npm start` to check the
   receivers are reporting (`http://localhost:8787/positions` lists what it hears). For real,
   `GOOGLE_APPLICATION_CREDENTIALS=<service account file> npm start`; the file must never be
   committed (`.gitignore` already refuses it).
5. **Or let the boards lay it out.** Each board also broadcasts as a beacon (major 3, minor =
   its number), so the boards hear each other. Once in a room whose size you did tape (step 6),
   the service works out how loud a board is at 1 m and how the signal fades, and saves it at the
   top of `rooms.json` as `boards`. From then on, any room set to `"layout": "auto"` (on the
   setup page or in `rooms.json`) is measured by the boards themselves: tape them high in the
   corners in order (stand at the door looking in: r1 front-left, r2 front-right, r3 back-right,
   r4 back-left), plug them in,
   and within a minute the room's width, depth and corners follow their signals (`GET /layout`
   shows the fit). Expect the size to be right to about a metre; a taped room is better when
   there is time for a tape. A board off its corner shows as a bad fit in the log and on the
   dashboard. The order is the one thing the boards can't tell: r1 and r2 swapped mirrors the
   whole map, so write each board's number on it and tape them in order. A mirrored map still
   places tools the same distance from every board, so nothing here shows it, but the phone's
   camera view can never line such a room up (found in the home room, 2026-11-18).
6. **Lay the room out, in the room.** Open `http://localhost:8787/setup` on the laptop running
   the service (only that laptop can; the rest of the Wi-Fi gets a refusal). Measure the room
   with a tape, type its width and depth, and pick each board's corner as seen from the door.
   The live readings tell the boards apart: stand next to one holding a beacon and its bar
   climbs. Save: the service places tools with the new layout from the next second, writes it
   back to `rooms.json`, and the dashboard's plan redraws within a few seconds.
   Boards high on the wall: give each receiver its height in metres as `y` and the room the
   height tools usually sit at as `toolHeight` (1 m when left out). The setup page doesn't ask for
   them yet; send them with `PUT /rooms/{id}` (it keeps everything the page sets), and a later
   save on the page keeps them.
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
   - One board pulling every fix towards it or away from it may hear high or low. Measure it
     with the beacon resting (not held: a hand and body take 5 dB) at four or more known spots
     spread over the room, 30 s each. `/readings` shows each board's latest second only, so poll
     it every second through the 30 s and take each board's median yourself. Send each spot's
     place and those medians to `POST /rooms/{id}/hearing` from the laptop:
     `{"spots": [{"x": 0.7, "z": 1.0, "y": 0.73, "readings": {"r1": -60, "r2": -78, "r3": -75, "r4": -75}}, ...]}`.
     It answers each board's `hearsLowDb`, how far its readings still stray (`residualDb`) and
     `consistent`; add `"apply": true` to save them. When `consistent` is false the spots disagree
     by more than any board's offset, 0 for every board is the better guess, and `apply` is
     refused unless `"force": true`. A board whose readings stray far while the others fit is
     more likely misplaced, swapped or blocked on one side than hearing low. Offsets the service
     set by itself before 28 October 2026 stay in `rooms.json`: set them to 0 on the setup page. The boards
     hearing each other can't measure this (it cancels each board's antenna and can't tell a
     board that sends loud from one that hears low), so the service only logs it now.

## What to expect

Positions within 1 to 3 m, updated every second, smoothed so a still tool stays still. The
service only writes to Firestore when a tool moved 0.2 m, its confidence changed, or a minute
passed, and at most every 2 s per tool, so a quiet room costs a handful of writes a minute. A
phone with the app open adds up to 30 a minute (its track for AR, below). A
tool the boards can no longer place (fewer than three hear it) is not rewritten, so its age on
the phone and the dashboard keeps growing until it shows grey.

Confidence says how far to trust a dot. It falls when the boards disagree and also when the answer
rests on one board: the service refits with each board left out, and if that moves the dot far, one
board (shaded by a TV or a body) is carrying it. With only three boards there is nothing to check
against, so the dot is never "Sure". In simulation of the presentation room, about 3 in 10 fixes
more than 1.2 m off still say "Sure" (it was 7 in 10), and about 2 in 3 fixes within half a metre
do (it was 9 in 10).

The setup page shows, per board, how many of a beacon's adverts it caught per second ("/s"). A
board listens on one channel at a time, so from a 100 ms beacon it catches about 10 at best,
whatever the channels; the number is for comparing boards, not against a target. A board well
below the others is losing radio time to its Wi-Fi or its own advertising. To measure that, flash one board with
`#define BOARD_ADVERTISE 0` in `config.h`, compare its "/s" with the others' for ten minutes with
the beacon in the middle of the room, and flash it back (auto layout needs every board advertising). A
carried tool shows up about 4 to 7 s behind (estimated: about 4 s in simulation, plus up to 3 s
for the board's report, the Firestore write and the redraw): the 4 s median and the smoothing are what keep a still
tool still. Receivers that stop reporting are named in the service's log
once a minute.

Phones running the app broadcast as beacons too, on the same UUID with major 2 (tools are major 1),
so the receivers place the person on the room map the same way; the service writes them to
`toolPositions` with `kind: "person"`. A phone's radio is not a coin-cell beacon and reads
differently at 1 m, so the setup page's signal model has its own "Phone reading 1 m from a
board" field: hold a phone 1 m from a board and type what it reads, or leave it blank to use the
tools' number.

A phone's document also carries what the app's AR finder needs to line the room up with the
phone's camera ([ADR 0008](../docs/adr/0008-ar-pin-on-the-tracker.md)):

- `track`: its positions over the last 8 s before the map's smoothing, oldest first, about one a
  second (with a gap where the boards couldn't place it). Each is `x`, `z`, `t` (ms, the
  service's time), `c` (its confidence) and `b`: per board, the signal the fit counted with (dB, its
  median with the hearing correction added) and how old that board's newest reading was (ms).
- `sentAt` (the service's time at the write) and `sentSteady` (the same moment on a clock that
  means nothing by itself), with `run`, a name for this run of the service, since both start
  afresh each run. The service's time is the laptop's time of day when it started plus the time
  run since: it never steps, whatever a network sync or waking from sleep does to the time of
  day. `sentAt - t` is how long before the write a fit was made. The app never compares the laptop's clock with its own:
  the smallest "arrived minus sentSteady" it has seen in a run is its offset.
- `windowMs`: how long a window each board's median is taken over (4000), which is how far back
  a fit looks. A fit trails the phone by about 2.5 to 3 s (half the window, plus the board's
  report; estimated, not yet measured with a phone).

A phone is written while the boards place it: every 2 s while its dot moves and every 4 s while
it stands, so at most 30 writes a minute, and 30 reads a minute per listener, while the app is
open, and each write carries twice the longest gap's worth of fits, so a listener that misses
one loses none. One write goes out at a time: a write that hangs on a dropped connection makes
the next ticks skip instead of queueing up behind it, and after 10 s it is given up on (the log
says so) and the next tick writes what is current. The trade: a write given up on can still land
later, and then shows an old position as fresh until the next write a moment after; measured
against the emulator, the first write after a one-minute outage otherwise came 40 s after the
connection was back. `GET /positions` leaves the track out because nothing reads it there; it is
not private (every signed-in user can read it from Firestore, and `GET /readings` shows each
board's signal of every phone to the whole network).

The room's plan in `rooms/{id}` carries each board's height (`y`) and the room's `toolHeight`
where `rooms.json` has them, so the AR finder can draw at the right height. A room without
`toolHeight` is located as if tools sat at 1 m; a reader must assume the same. Never the keys.

## Security

- A report is only accepted from a receiver id in `rooms.json` with that receiver's key; all
  refusals get the same answer. Keys travel in plain HTTP on the workshop Wi-Fi, so keep the
  service on the LAN (don't forward the port) and treat the keys as that LAN's secret.
- The receivers never connect to beacons and never write to Firestore; only the service does,
  with a service account, and the rules allow no client to write `toolPositions`.
