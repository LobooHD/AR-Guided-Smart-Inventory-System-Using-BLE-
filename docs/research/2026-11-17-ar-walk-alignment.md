# Lining the room up with the phone's camera by walking, 2026-11-17

Asked by Salem: build AR on top of the receivers' tracker, find the tracker's limits first, no
standing still and turning. This note is the research behind
[ADR 0008](../adr/0008-ar-pin-on-the-tracker.md). Everything here is from reading the code,
simulation and four reviews; **nothing was measured in a room**. The noise sizes in the
simulations are guesses, so the numbers say what to expect if the guesses hold, no more.

Code read: branch `fix/receiver-hardening` (1101346) with the `faster-map` and `ar-track`
patches; the AR code removed on 24 October (`git show c1258b3:...`).

## The idea

The receivers place the phone in the room's metres, one to two metres off each time. ARCore
knows the phone's path to centimetres, but in a frame that starts wherever the app was opened.
Three numbers relate the two frames (a turn and a shift on the floor; both are in metres and
both have x to the right and z ahead seen from above, so no scale and no mirror). Lay the
camera's path over the receivers' fits of the same walk and solve for the three.

## What the tracker gives, and its limits

| Limit | Source |
|---|---|
| A fit is made from each board's median over 4 s, and a board's report holds the second before it was sent: a fit trails the phone by about 2.5 s | `track.ts`, `main.cpp`; arithmetic, not measured with a phone |
| A board that stops hearing the phone keeps counting with its last reading for up to 8 s (`KeepMs`) | `track.ts` |
| Fits at the room's far end are pulled 2 to 3 m towards the centre; readings at the same distance differ by up to 19 dB | `2026-10-28-home-room-walk.md`, `2026-10-28-board-hearing.md` |
| The phone is a directional transmitter: -13 to +15 dB per board against the coin-cell beacon, 3.75 dB quieter at the chest | measured 2026-10-28 |
| The body behind the phone shades the boards behind the walker (about 10 dB in published measurements), which pushes every fit the way the phone faces | Leith & Farrell 2020, https://arxiv.org/pdf/2006.06822; not measured here |
| The map's dot is smoothed and seconds behind a walker; the `track` field skips that smoothing only | `track.ts` |
| `t` and `sentAt` were the laptop's time of day, which can step | `positions-store.ts`; the service now keeps its own clock that never steps (`service-clock.ts`) and sends `sentSteady` and `run` |
| The phone only broadcasts while the app is on screen; a pause stops and restarts scan and advert, and Android gives no results after 5 scan starts in 30 s | `AppBootstrap.cs`; https://punchthrough.com/ble-scan-returns-no-results-on-android/ |
| A phone that fails to start advertising is only logged, the app isn't told | `BeaconAdvertiser.kt` |
| ARCore re-placed its map by 2 to 4 m in 6 of 9 walks on 22 October (the old flow: turning on the spot, phone at the floor). It corrects its map silently while still "tracking", and a turn of the map about the phone moves no position | project notes; ISPRS 2019 study, https://isprs-archives.copernicus.org/articles/XLII-2-W17/135/2019/isprs-archives-XLII-2-W17-135-2019.pdf |

## Simulations

`2026-11-17-ar-walk-alignment-sim.py` (Python, the first check) and `WalkSimulation.cs` in the
core tests (the same chain, kept as a test: boards in the home room's corners, a reading a second
per board with 4 dB of fast and 5 dB of slow noise, the service's 4 s median and fit, a document
every 2 s arriving 0.3 s or more later, and optionally boards ahead of the phone hearing it
louder and boards behind quieter).

First check (Python, 400 walks each, no facing effect):

| Walk | Turn error, median (p90) | A spot near the walk drawn off by, median (p90) |
|---|---|---|
| 8 s | 16° | 1.14 m (2.31) |
| 12 s | 9.9° (23.8°) | 0.65 m (1.17) |
| 30 s | 7.1° | 0.60 m (1.12) |
| 12 s, fit matched with its own moment instead of its window | 19.5° | 1.01 m (1.77) |
| 12 s, quieter (3 + 2 dB) / harsher (5 + 8 dB) | 6.2° / 16° | 0.32 / 1.01 m |

The aligner as built (C#, 60 fixed walks each; "ahead louder" is how many dB a board straight
ahead of the phone gains and one straight behind loses). To print it again:
`dotnet test unity/CoreTests --filter TheTableInTheResearchNote --logger "console;verbosity=detailed"`.
The spot is in the middle of the room's far end, a metre from the wall:

| Walk | Ahead louder | Turn error, median (p90) | Near spot off by, median (p90) |
|---|---|---|---|
| L, 12 s | 0 dB | 10.5° (23.8°) | 0.95 m (1.55) |
| Around the room, 30 s | 0 dB | 7.4° (19.6°) | 0.58 m (1.05) |
| Around the room, 30 s, pull not fitted | 0 dB | 6.1° (16.4°) | 0.52 m (0.93) |
| L, 12 s | 6 dB | 14.8° (35.5°) | 1.01 m (1.56) |
| Around the room, 30 s | 6 dB | 6.1° (14.1°) | 0.45 m (0.83) |
| Around the room, 30 s, pull not fitted | 6 dB | 22.4° (30.3°) | 0.71 m (1.26) |
| L, 12 s | 10 dB | 24.1° (49.8°) | 1.13 m (1.73) |
| Around the room, 30 s | 10 dB | 5.5° (12.1°) | 0.35 m (0.70) |
| Around the room, 30 s, pull not fitted | 10 dB | 30.8° (39.3°) | 0.88 m (1.31) |

A spot 4 m from where the user walked is off by more: the turn error swings it (10° over 4 m is
0.7 m). The aligner's stated uncertainty includes that, and in these runs the true error was
within twice the stated one in 97 of 100 walks or more.

What the simulations settled:

- **Match each fit with its window.** Pairing a fit with where the camera was at the fit's own
  time doubles the error.
- **The lag need not be exact.** 0.4 s off costs about a tenth more error, 1.6 s off half as
  much again. The default is 0.8 s after the window's end (0.5 s for the boards' report, 0.3 s
  for the fastest document trip); both are estimates.
- **The facing pull is the big one.** With boards ahead 6 to 10 dB louder, a walk around the
  room came out 20 to 30° wrong; fitting how far the fits are pulled the way the phone faces
  brought it to 5 to 6°. On a single L it helps less, because there a pull and a turn look
  alike; only walking in more directions separates them.
- **Standing still adds nothing** and must not drown the walk: fits from one spot count as
  three at most.

## What the four reviews changed

Reviews by four agents with different briefs (AR and vision, radio and hardware, networks,
software), each asked to find what breaks. Their own simulations used harsher radio models
(a fixed per-board bias across the room, a 10 dB body shadow, a random phone aerial pattern)
and got 20 to 35° median turn error on a 20 s L walk, 10 to 13° on loops and out-and-back
walks. Taken up:

| Finding | What was done |
|---|---|
| The body shadow biases the turn, and the bias follows the walk's shape (radio; AR and vision) | The pull along the phone's facing is fitted; the stated uncertainty grows when the walk can't tell a pull from a turn; each fit now carries what every board heard (`b`), so the stronger fix (refitting the spot on the phone with the facing known) can be tried on recorded walks |
| The laptop's time of day can step; a late or cached document must not count (networks) | `sentSteady` and `run` from the service; the offset creeps up slowly and restarts on a step; the aligner takes fresh documents only (the camera screen, when built, must not hand it cached ones) |
| Writes could queue up and land out of order (networks) | One write at a time in the service |
| `FirestoreMapping.Num` returns a float: a clock time in ms would lose minutes (software) | The track is parsed in the core with doubles, and tested |
| The accuracy first quoted was for a spot next to the walk (AR and vision) | The uncertainty is stated per spot, growing with its distance from the walk |
| A jump of ARCore's map can be a turn about the phone, which no position check sees (AR and vision) | A misfit that stays lets go of the older fits; anchors as a jump sensor are planned for the camera side |
| Reaching the tool would close the AR screen; Back would land on the picker; the screen could sleep mid-walk (software) | Planned for the camera screen |
| An A4 picture needs the camera within about half a metre to be detected (AR and vision, from ARCore's "25 % of the frame" rule) | The pictures, if built, are large posters; own ADR first |

Not taken up yet, on purpose: a shorter window and quicker board drop-out for phones in the
service (it would change the map's dot, which was tuned in the room), and the phone's own
signal along the path (after the first recorded walks).

## What the code check changed

Step 1's code was checked by four more agents (the alignment maths, the service and its
documents, Salem's asks and the repo's rules, and a tester writing tests to break it). Found
and fixed, each with a test:

| Finding | What was done |
|---|---|
| A stand after a good walk wore the answer down: each solve was compared with the last answer, not the best, and slid from 18° to 92° of doubt in small steps (maths) | The newest answer is used unless the best of this AR session is clearly surer |
| The doubt added for an unknown pull was worked out over every fit, not over the spots and weights the fit uses: between a fifth and 121 times what a wrong pull really does to the turn (maths) | Worked out over the same spots and weights; a test compares it with what a wrong pull does |
| Three slow documents in a row (a few seconds of bad Wi-Fi) were taken for a clock step and threw every fit away, twice (maths) | On the service's steady clock a late document is only ever a slow trip; nothing is thrown away |
| The average facing over a window counted whole pose steps at the window's ends (maths, tester) | Cut at the window like the position |
| A confidence that is not a number went through to the answer's uncertainty (tester, by fuzzing) | Counts as no confidence |
| A Firestore write that never came back stopped every later write until the service was restarted (tester) | Given up on after 10 s |
| The laptop's time of day set back stopped every write for the size of the step, kept old readings in the boards' medians and gave two fits the same time (tester; service verifier: 0 writes in 50 s after a 60 s step) | The service runs on its own clock, the time of day at its start plus the time run since |
| A standing phone is written every 4 s with 6 s of fits: one missed write lost two fits (service verifier) | Each write carries 8 s of fits |
| After a one-minute outage the one write in flight held every write back for 40 s more, with nothing in the log (service verifier, against the emulator) | Given up on after 10 s and logged; the trade is in `receivers/README.md` |

Found and left, because they need the room or the camera side:

- **A trip that is slow all the time is invisible.** The offset reads the fastest trip as none,
  and 0.3 s is assumed. With every document three seconds late the turn error went from 13° to
  41° and 15 % of answers were more than three times their stated doubt (tester, 20 walks).
  The out-and-back walks below measure the real lag.
- **Fitting the pull costs a little where there is none** (7.4° against 6.1° around the room;
  the tester's own loop: 10.0° against 5.6°) and gains a lot where there is one. Whether the
  home room has one is the first thing the recorded walks say.
- **A straight walk with a strong pull fails** (36° median at 10 dB over 5 m): a pull and a
  shift look alike. A tight circle or pacing two metres gives no answer at all, and says so.
- **A move of the camera's map that it doesn't report** is let go of only after many seconds
  (the misfit has to pass 2.2 m three times): a jump of a radian and 3.6 m kept a wrong answer
  for a median of 17 s. The camera side must catch it: a jump in the pose between two frames,
  and anchors for a turn about the phone.
- The fitted pull also takes in a wrong lag (walking pace times the error), so it is not a
  measurement of the body's shadow.

The reports are with the patches (`review/code-*.md`).

## To measure in the room (first test)

1. Record walks with the AR screen open (camera path, each document as it arrives, each fit's
   board readings, the phone's reading of the tool): an out-and-back along a taped line five
   times, an L, and a walk around the room.
2. From the out-and-back: half the difference between the outbound and the return offsets of
   the fits is the facing pull in metres; their mean gives the true lag.
3. Adverts per second per board for the phone while walking (the setup page's "/s").
4. One minute standing in the centre facing each of four directions: how far the fit moves with
   the facing alone.

## Sources

- ARCore fundamentals and anchors: https://developers.google.com/ar/develop/fundamentals,
  https://developers.google.com/ar/develop/anchors
- ARCore Augmented Images limits: https://developers.google.com/ar/develop/augmented-images
- AR Foundation 6.0 changes: https://docs.unity3d.com/Packages/com.unity.xr.arfoundation@6.0/manual/whats-new.html
- Hologram stability on ARCore phones: https://ar5iv.labs.arxiv.org/html/2109.14757
- Body and orientation effects on Bluetooth signal strength: https://arxiv.org/pdf/2006.06822
- Firestore quotas: https://firebase.google.com/docs/firestore/quotas
