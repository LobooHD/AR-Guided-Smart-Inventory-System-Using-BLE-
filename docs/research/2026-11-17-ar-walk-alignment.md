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

The reports are with the patches (`step1/reviews/code-*.md`).

## What the code check of the camera view changed

Step 2 (the camera view) was checked by four more agents: a validator against Salem's asks and
the repo's rules, a computer engineer on the view's logic, an AR engineer against the sources
of AR Foundation and ARCore 6.6.2, and a tester writing tests to break it. Found and fixed,
with a test wherever the code is plain C#. The tester's own tests (lifecycle, camera faults,
network faults, the trace, the walks) are in the suite now; of 102 deliberate breakages of the
code the earlier tests had caught 66:

| Finding | What was done |
|---|---|
| The arrow pointed backwards at a pin under the phone and 16° to 26° too far round for a pin to the side: it aimed at the pin's point from a spot a metre ahead of the lens (AR engineer, by running the transforms) | The arrow turns by the bearing along the floor from where the phone is to the pin (`FloorFacing.BearingDegrees`) |
| Holding the phone to the tool covers the lens: the camera lost its place, so "Found it" never came and the line-up was thrown away (validator, computer engineer) | The tool counts as reached from the signal alone, for 3 s after the last reading that close, camera or no camera, and a loss with the phone held to the tool does not break the path |
| "Open this tool" came and went with each beacon reading (validator) | The same 3 s hold |
| One document that could not carry a pin reset the pin's 2.5 m / 3.2 m hold, so the pin blinked at the edge (computer engineer) | Only a new search resets it |
| "In another room" was decided from the phone's own position however old, a cached one included (computer engineer) | A stale or cached position of the phone is not compared |
| No hold on "close": the headline flipped at 1.5 m (computer engineer) | Close from 1.5 m, until 2 m |
| One frame without tracking hid the pin and changed the headline (computer engineer) | A loss shows after 0.4 s |
| A camera that runs but never finds its place said "Starting the camera" for ever (validator, computer engineer, AR engineer) | After 5 s it says the camera can't tell where it is; a session that switched itself off reads as unavailable |
| A frame stall longer than a second went unnoticed, because the loss was timed only when a frame arrived during it (computer engineer) | Timed from the last tracked frame |
| With the camera refused or unusable the signal meter read "Not heard" (validator) | The signal is read and shown whatever the camera does |
| A sentence told the worker to point the phone (validator) | Reworded; the test's ban list has "point the" and "aim" |
| One refused anchor switched the map-jump watch off for the rest of the search (AR engineer) | Tried again at the next drop point; three refusals in a row are noted in the trace |
| `ARSession.notTrackingReason` is refreshed only when the state changes, so "relocalizing" was nearly always false (AR engineer, from the source) | Read from the subsystem each frame |
| The scene builder left the AR rig wherever the Scene view was looking (AR engineer, from the source) | Poses zeroed after parenting |
| The beam ran through the hovering marker and the two swapped drawing order with each step (AR engineer) | The beam ends under the marker |
| The doubt ring's band widened with the ring, 0.4 m wide at 3.2 m (AR engineer) | A ring mesh per radius, the band stays 2 cm |
| A trace write that failed threw in every frame (AR engineer) | The trace stops itself |
| The trace replayed the aligner but not what the worker saw (computer engineer) | The trace carries what was shown, the camera's state, the tool's position with its age, and each solve's time and answer |
| A pin from the old map came back when the map moved while the phone was held to the tool (tester) | The touched spot is taken only from a pose on the current map |
| One stray "immediate" reading two metres from the tool moved the pin 1.7 m to the phone, for the rest of the search (tester) | The reading has to hold for a second before the phone's spot becomes the pin |
| A tool touched and then carried off kept its pin at the empty spot (tester) | The touched spot is let go when the receivers place the tool in another room, or 3 m from where they did at the touch |
| A pose that was not a number reached the screen as "About NaN m" (tester) | Such a frame counts as one without tracking; the wording never prints a number that isn't one |
| A reading flapping between near and close changed the headline 59 times in 18 s (tester) | Close by the signal holds for 2 s |
| A minute without frames and a 5 m move was not taken for a jump, and a camera that stopped and came back kept its old pin (tester) | The walking allowance stops growing after a second; a camera that stops voids the line-up |
| A room's raw id stood in a sentence while the room list was still loading (tester) | "Another room" until the name is known |
| A pin dead behind was called "to your right" (tester) | "The pin is behind you" past 135° |
| ARCore and depth were set to Required (there before this change): a phone without ARCore could not install the app at all (AR engineer) | Optional. **UNVERIFIED:** the effect on the store listing; nothing was built |

Found and left, with the reason:

- **Each document from the service runs a full solve on the main thread**: 5.8 ms and 155 KB on
  a desktop (computer engineer), several times that on a phone. Poses are kept at 22 a second
  instead of every frame, and each solve's time is in the trace (`S` lines). Whether it costs a
  frame is read from the first recorded walks.
- **The arrow's direction does not use the signal**, only its glow does, and the glow rises over
  the last few metres (validator). The phone's own readings along the path are step 3, after
  the recorded walks.
- **Pacing three metres up and down one line is the weak walk** (tester, 288 simulated walks
  over six routes, at half, normal and double noise and with a 6 dB body shadow): the first pin
  comes at a median of 15 s against 9 s for the other routes and can be 4.6 m off, and at
  double noise 2 of 12 runs never got a pin. On the other routes the pin is 0.4 to 1.5 m off
  at first (median) and 0.4 to 1.0 m at the end; the worst single pin was 3.6 m off, under the
  body shadow. Standing still never gave a pin (48 of 48). No pin was ever more than three
  times its circle from the tool; 10 of 288 runs passed twice at some moment.
- **Documents that are all late by the same amount** move the pin by walking pace times the
  lag: fine up to 3 s (worst 1.8 m), up to 2.6 circles off at 5 s (tester). It can't be told
  from the clocks' offset; the out-and-back walks measure it.
- **The pin's spot jumps by more than a metre between two seconds now and then** (13 times in
  72 simulated walks, tester). `PinView` glides the pin at 1.5 m/s, so it slides and doesn't
  hop; whether that reads well is for the room test.
- **Every number in `ArFinderTuning` is a guess** (the holds, 0.4 s, 5 s, 10 s of silence, the
  0.5 m jump, the 3 m that lets a touched spot go): none has been tried in a room.
- `TrackingScreen.cs` was past 250 lines before this change and still is.

## First room test, 2026-11-17 (home room, one search)

Salem's phone (SM-S918B, Android 14), test APK from `9fad22d`, tool "Pipe Wrench 24in" on the
middle table. One recording, `walk-20261117-195920.csv` (kept in the project's files under
`ar-pin/walks/`, with the app's log), read on 2026-11-17. Numbers below are from that file
unless a line says otherwise.

| What | Value |
|---|---|
| Camera tracking | 158 s, 38.2 m walked, 14 poses a second; no loss and no jump of the pose |
| Documents with the phone's track | 53, one every 3.0 s (median; longest gap 7.7 s), 424 fits |
| A solve on the phone | 0.45 ms median, 1.0 ms at most |
| First line-up | 11.8 s after tracking began, on 25 fits, likely turn error 86 degrees |
| Line-up later | turn 73, then up to 164, then 118 to 124 degrees from 240 s on; likely error 29 degrees after 16 s, 13 degrees from 240 s |
| The receivers' fix of the still tool | 19 values, x 1.01 to 1.83, z 3.80 to 4.41; mean (1.48, 3.99) |
| The phone's own reading of the tool | 7.9 a second; median -58 dBm, a tenth below -64, a tenth above -53, never above -50 |

What it says:

- **The pin stood about a metre from the tool, and the metre is the receivers' fix, not the
  line-up.** The middle table is spot S5 of the 28 October walk, (1.9, 3.15). The fix of the
  tool was 0.70 to 1.36 m from it (mean 0.96 m), further from the door and further left. With
  the final line-up, the camera was at room (1.35, 3.5) facing the far wall when Salem stood
  with the tool "right to my right": the table is then 0.65 m to the right, as he said.
  **UNVERIFIED:** that the tool sat on S5 exactly (Salem: "the middle table"), and the camera's
  true spot; no tape was used. On 28 October the same spot, with nobody next to it, was fixed
  0.23 m off. The person standing at the tool is not what moved it: the laptop's session
  measured the same metre with nobody near the tool that evening and traced it to board r4,
  whose correction (`hearsLowDb`) stood at zero; it was put back at 20:22, before the second
  search (reported by that session, not measured here).
- **The phone's own reading does not rise on the way in.** Sorted by distance to that table
  it is -58 dBm at 0.4 to 0.8 m and -58 at 1.6 to 2.0 m. A fit of distance against reading
  along the walked path finds no spot (its best answer runs to the edge of any search area).
  Step 3 as planned (the phone's readings pull the pin in over the last metres) has nothing to
  work with in this room short of touching the tool; the phone never read "immediate" in this
  search, so the touch was not tried.
- **The pin was shown too early.** For the first 20 s after the first line-up it stood 1.7 to
  2.7 m from the table, with the likely turn error at 25 to 86 degrees. The rule was changed after
  the second test (below).
- **The marks never worked.** `MapJumpWatch` added an `ARAnchor` component to its own object.
  AR Foundation 6.6.2 (`ARTrackableManager.CreateTrackableFromExisting`) files such an anchor
  with its spawner before giving it its id, so every one is filed under the empty id: the
  second trips `Assert.IsFalse` in `TrackableSpawner.RegisterCreatedTrackable` (five times in
  this search, the red lines in the development console), and when ARCore reports the anchor
  the spawner makes a second object for it and the first stays "pending" for good, which the
  watch skips. Read in the package's source on the PC. Fixed by asking
  `ARAnchorManager.TryAddAnchorAsync`, which makes the object itself. **UNVERIFIED** on a
  phone; with the marks working, how often 0.3 m or 5 degrees is passed is unknown.
- Not measured, because the walk was not along a taped line: the lag and the facing pull.

## Second room test, 2026-11-17 (home room, one search with two touches)

Same phone, tool and table; test APK from `85d7678`, after r4's correction was put back. One
recording, `walk-20261117-202807.csv`, read on 2026-11-18. Salem held the phone against the
tool twice ("You've reached it" at 179.5 s and 252.1 s on the recording's clock), so for the
first time there is a true spot to hold the pin against: where the camera stood at each touch.
Numbers are from the file, played back through `WalkAligner` (`RecordedWalkTests` does the
same).

| What | Value |
|---|---|
| Camera tracking | 117 s (136.3 to 253.4 s), 27.5 m walked |
| The map marks | worked: one move of the map caught at 207.5 s, 71 s into the search; the line-up and the touched spot were forgotten there, as built |
| The receivers' fix of the still tool | 18 values, x 2.07 to 2.68, z 2.57 to 3.28; mean (2.30, 2.92), 0.46 m from S5 (first test: 0.96 m) |
| The phone's reading of the tool | "immediate" only while held against it: -52 to -32 dBm, median -43 during the 15 s of the first touch. Walking before that touch, the median is -55 dBm within 0.5 m of the tool and -56 at 0.5 to 1 m; no reading short of "immediate" passes -44 |

The pin against the touched spot, at each document (the pin as the line-up alone places it,
without the touch; "claimed" is `SigmaAt` the tool):

| When | Pin from the touched spot | Claimed | The room's turn |
|---|---|---|---|
| 144.8 s, first line-up (8.4 s after tracking) | 1.17 m | 2.41 m | 9 degrees |
| 147.8 to 157.9 s | 1.11 to 1.46 m | 0.86 to 1.29 m | -10 to 6 |
| 161.0 to 177.0 s | 0.28 to 0.75 m | 0.68 to 0.74 m | 24 to 53 |
| 179.1 to 206.4 s (the first touch is 179.5 to 194.9 s) | 0.69 to 1.04 m | 0.57 to 0.74 m | -65 to -78 |
| 219.5 s, first line-up after the map moved | 2.18 m, with the camera 2.5 m from the tool | 1.75 m | -40 |
| 222.6 to 229.5 s | 0.50 to 0.96 m | 1.05 to 1.23 m | 58 to 62 |
| 232.5 to 249.8 s | 0.10 to 0.35 m | 0.76 to 0.94 m | 27 to 46 |

What it says:

- **With the receivers' fix right, the pin ends within a step of the tool** (0.10 to 0.35 m in
  the last 17 s). The metre of the first test was r4.
- **The pin is shown too early, in both searches.** Under the rule then in force (up once the
  claimed error at the tool is 2.5 m or less) it went up at the first line-up, 8 to 12 s after
  tracking: 1.17 m from the tool here with the user 1.3 m from it, and in the first search
  2.5 m from where it later stood. With under 0.8 m claimed the pin was 0.10 to 1.04 m off
  (13 of 19 documents within 0.75 m); with 0.8 to 1.3 m claimed, 0.17 to 1.46 m. So the rule
  is now: up once the claimed error is within `PinNearMetres` (0.8) next to the user, and
  within `PinShareOfTheWay` (half) of the way to the tool from further off, at most 2.5 m. The
  way is the distance to where the pin would be drawn, counted short by the claimed error: at
  219.5 s the pin would have been drawn 4.2 m from the camera with the tool 2.5 m away, and a
  pin thrown far by a wrong turn must not loosen its own rule (found in the code review of
  18 November). Played back, the pin then goes up 24.7 s after tracking and 0.28 m from the
  touched spot (first stretch), 32.1 s after the map moved and 0.10 m from it (second
  stretch), and in the first search 29.9 s after tracking, 1.03 m from where it ended instead
  of 2.50 m. The looser limit from across the room came into play in neither search; the room
  is too small for it. A pin that is up still stays up. The bar shown while lining up is
  measured against the 0.8 m wherever the user stands, so it does not run back as they walk
  towards the tool.
- **The room's turn is not known as well as it claims while the walk stays in one place.** The
  walked spots spread about a metre around their middle in this search (`Spread` 0.8 to 1.1 m).
  The turn went from 52 to -65 degrees between two documents at 179.1 s, claiming 30 degrees
  of likely error both times; after the map moved it came back to 27 to 62 degrees. With the
  pull not fitted (`FitsPull` off) it holds 42 to 59 degrees from 161 to 201 s and goes to -63
  at 204.3 s. At the jump the pin went from 0.34 to 0.77 m off, not more, because the tool was
  within a metre of the middle of the walk. **UNVERIFIED** why: fits whose error changes smoothly from place to
  place would look like a turn, and five fits may count for less than one new one in a room.
  Not changed; a walk across the room is the test.
- **The touch is not what threw the turn.** The jump came 0.4 s before the first "immediate"
  reading, and leaving out every fit made of readings from the touch changes nothing (turn
  -66 against -65 to -78, pin 0.69 to 1.12 m off against 0.68 to 1.03 m). Tried and dropped.
- **A map move costs the touched spot.** After 207.5 s the pin came from the receivers again
  and was 2.18 m off at first. Not changed. An idea, not built: fit how the marks moved and
  carry the line-up and the touched spot over.
- **Step 3 has nothing to work with here either**: the phone's reading tells "against the tool"
  from "not", and nothing in between.

## Third room test, 2026-11-18 (home room): the pin stands where the user walks

Test APK from `6e9dd81` (the 0.8 m rule, before the review's fixes). One recording,
`walk-20261118-153638.csv` (in the project's files under `ar-pin/walks/`), 131 s, 44 m walked.
Salem's account: he walked between r1 and r2, the tool sat on the coffee table in the middle
of the room as before, and the pin kept being drawn between r1 and r2, where he walked. He
touched the tool at the end (1086.4 s). Numbers are from the three recordings, worked out with
throwaway scripts on 2026-11-18; the laptop's figures are that session's report.

| What | Value |
|---|---|
| The receivers' fix of the tool | x 2.05 to 2.77, z 1.91 to 3.08 in the recording; never nearer the r1/r2 wall than z 1.68 in the laptop's log of the whole 19 minutes the phone was heard |
| The receivers' fits of the phone | 230, mean (2.47, 3.24), z 1.71 to 4.79: mid-room throughout |
| Each board's level for the phone (with `hearsLowDb`) | medians r1 -68, r2 -68, r3 -62.5, r4 -73.5 dB: the far board r3 is the loudest |
| The camera's map | moved (the marks) five times and jumped 1.0 to 1.6 m five times, ten forgets between 1014 and 1081 s; the app's log has two "low memory" lines |
| The pin | up 14 to 17 s after each of the three longer stretches began ("shown Close") |

**The receivers' fits of the phone barely follow the phone, in all three recordings.** Each fit
beside the camera's mean spot over its four seconds, per stretch of one camera map:

| Stretch | Camera's spread | Best scale | Left over: scaled / rigid / fits taken as one point | Explained by the camera path |
|---|---|---|---|---|
| 17 Nov 19:59, 152 to 311 s | 1.21 m | 0.34 | 0.95 / 1.24 / 1.03 m | 16 % |
| 17 Nov 20:28, 136 to 208 s | 0.70 m | 0.64 | 0.92 / 0.96 / 1.02 m | 19 % |
| 17 Nov 20:28, 208 to 254 s | 0.98 m | 0.53 | 0.70 / 0.83 / 0.87 m | 36 % |
| 18 Nov 15:36, 961 to 1014 s | 0.72 m | 0.45 | 0.68 / 0.79 / 0.75 m | 18 % |
| 18 Nov 15:36, 1050 to 1081 s | 0.88 m | 0.38 | 0.35 / 0.65 / 0.49 m | 48 % |

"Best scale" is how far the fits move for each metre the camera moves when a turn, a shift
and a scale are fitted; "rigid" is a turn and a shift only, which is what `WalkAligner` fits.
In three of the five stretches the rigid lay-over leaves more than taking every fit as the
same point. So the line-up carries little more than "the middle of the walk is where the
middle of the fits is", the fits sit mid-room, the tool sits mid-room, and the pin is drawn
near the middle of wherever the user walks.

What follows from it:

- **The 0.10 to 0.35 m of the second test was not accuracy.** Salem walked around the tool
  there, so the middle of his walk and the tool were the same place. This corrects the first
  bullet of the second test above. The pin rule (0.8 m) is honest about the line-up's own
  claim, but the claim rests on a track that does not carry the phone's place.
- **It is not the lag.** With the lag scanned from -2 to 10 s the best match is at -1 to 0.8 s
  in every stretch (`LagSeconds` is 0.8).
- **The raw board levels say mid-room too.** Fitting the room's place directly to each board's
  level with a path-loss model (-57 dBm at 1 m, exponent 3.5, boards as on the laptop: r1
  (0.30, 0), r2 (3.34, 0), r3 (3.89, 5.93), r4 (0, 6.01)) and a shadow behind the phone's
  facing puts the walk of this search at room (3.1, 3.4) and (2.7, 3.0). Each board's level
  does change with the camera's place (3 to 10 dB a metre; the place explains 14 to 83 % of a
  board's spread, most for r3), and in three of five stretches the directions in which the
  four boards get louder fit the room as seen from its middle, with r1 and r2 about 25 degrees
  apart. **UNVERIFIED** which is true: the boards hear the phone wrongly at the r1/r2 wall
  (on 28 October a beacon held between r1 and r2 read r1 -70, r2 -81, r3 -70, r4 -81), or
  Salem walked somewhere else than the wall the plan calls r1/r2. A walk with stops under each
  board is asked for to settle it.
- **The phone's own reading of the tool** falls from -51 to -55 dBm (medians) within a metre to
  -60 to -66 at 1.5 to 2.5 m in the second test's two stretches; a path-loss fit along the
  camera's path was 0.5 to 2.3 m off the touched spot. Not enough to place the tool.
- **The camera's map was unsteady** in this search, ten forgets in 67 s. **UNVERIFIED** why
  (the phone was low on memory; the marks' 0.3 m and 5 degrees may also be too tight).

## Fourth room test, 2026-11-18 (home room): a measuring walk, and a mirrored map

No search: Salem was asked to stand about 15 s under each board and then hold the phone to the
tool, so the camera's path could be set against known spots. Recording
`walk-20261118-155444.csv` (project files, `ar-pin/walks/`), same APK (`6e9dd81`), 181 s. The
camera's map held from 2047.5 s to a 3.7 m jump at 2193.8 s (one "lost" at 2077.9 s moved the
pose 0.01 m), so the four stands before the jump are in one camera frame; the touch came after
it. Numbers were worked out with throwaway scripts on 2026-11-18; levels are the ones in the
recording's fits, which already carry `hearsLowDb`.

| Stand | Camera's clock, s | Camera (x, z) | r1 | r2 | r3 | r4 | Receivers' fit of the phone (mean) | Phone's reading of the tool |
|---|---|---|---|---|---|---|---|---|
| A | 2050.7 to 2079.3 | (1.25, 1.08) | -74 | -71.5 | -73 | -72 | (2.03, 3.03) | -63 |
| B | 2082.9 to 2114.8 | (2.82, -0.83) | -62 | -69 | -72 | -78 | (1.49, 1.71) | -65 |
| C | 2121.6 to 2161.0 | (5.76, 1.47) | -73.5 | **-53** | -68.5 | -72.5 | (2.71, 1.77) | -71 |
| D | 2171.8 to 2192.0 | (3.82, 3.10) | **-60** | -77 | -75 | -85 | (0.43, 1.03) | -70 |
| touch | 2197.6 to 2227.3 | after the jump | -63.5 | -59.5 | -60 | -71.5 | (2.50, 2.63) | -36 |

- **Where Salem stood.** C is under r2 and D is under r1: each hears its board 15 dB or more
  above every other, at the level the model gives for a board 1.1 m overhead. The camera puts
  C and D 2.53 m apart (the boards are 3.04 m apart), A 3.27 m from D and B 3.73 m from C. So A
  and B were about mid-room along its length, near the two long walls, not under r4 and r3.
  **UNVERIFIED** why (Salem has not been asked).
- **The map looks mirrored.** With C under r2 and D under r1, the room has to lie on A's and
  B's side of the line from D to C. Seen from above (Unity's x to the right, z ahead), that
  puts r1 on the left for someone facing the r1/r2 wall from inside. The map (`rooms.json`: r1
  x 0.30, r2 x 3.34, the room at z > 0) puts it on the right. `RoomAlignment` turns and shifts
  the room and cannot flip it, so with a mirrored map no walk lines up. Replayed through
  `WalkAligner` as built: with the map as it is, the line-up at 2191.7 s puts r2 0.3 m from C
  and r1 5.2 m from D, outside any room that holds the walk; with x replaced by 3.89 - x in
  every fit, it puts r1 0.4 m from D and r2 0.3 m from C (0.4 and 0.8 m when the stand before
  the "lost" is kept). Salem's own message of 2026-10-28, sent with a photo of that wall,
  agrees: "R1 is to the left and r2 is on the right" (found by the laptop's session on
  2026-11-18). The boards were placed on the map by hand that day with r1 called "front-left"
  at x near 0, and nobody checked which way x ran (the laptop session's account).
  The earlier searches could not tell: they stayed within a metre or two of the tool, where the
  fits' own error is as large as the walk, and the tool sits near the middle of the room's
  width, where a mirrored map moves the pin least.
- **How far the fits are from the truth** (taking the mirrored reading): about 0.7 m at D, 1.5 m
  at C, 1.6 to 2.2 m at A and 2.4 m at B, each pulled toward the middle of the room. The far
  boards hear the phone 10 to 16 dB louder than the model's exponent of 3.5 gives (r3 from under
  r2: -68.5 measured, -85 modelled), which is what pulls a fit inward.
- **The tool.** The touch is in a new camera frame, so it does not say where the tool is in the
  first one. Carried across the jump by the pose and the facing either side of it, it comes to
  about (3.4, 0.1); the mirrored line-up draws the tool at (2.8, 0.5), 0.7 m away, and the
  phone's own readings along the walk fit best at x 2.5 to 5.1, z 0 to 0.8. Rough, all three.
- **Checked a second way, 2026-11-18 16:16 to 16:19.** Salem held the tool up to each board in
  turn and named the corners; the laptop's log named the board that heard it loudest (by 8 to
  16 dB). Facing the far wall (wooden, with a door): right board r4, left board r3. The other
  end: r2 by the door with glass, r1 by the PC. The old map had r3 on the right of the far
  wall.
- **What follows.** The map was flipped on the laptop at 16:15:47 on 2026-11-18 (x became
  3.89 - x: r1 (3.59, 0), r2 (0.55, 0), r3 (0, 5.93), r4 (3.89, 6.01); the laptop session's
  report, with a backup of the old file; not read from here). Every
  room x in this note and in the notes of 28 October is in the mirrored map. The two recordings
  kept as tests (`Tests/EditMode/Walks/`) are too: what they show about the pin's rule holds,
  what they seemed to show about accuracy does not. No search has run on a right map yet.
- **The camera's map.** Besides the 3.7 m jump there was a 0.4 m step at 2191.9 s that the
  watch let through. Not looked into.

## Fifth room test, 2026-11-18 (home room): the first search on the map drawn the right way

The map was flipped on the laptop at 16:15:47; test APK from `f1d8c5c`, installed 16:22.
Recording `walk-20261118-165249.csv` (project files, `ar-pin/walks/`; kept as
`Tests/EditMode/Walks/home-room-2026-11-18-1652.csv`), 120 s, 35 m walked. Salem paced along
the r1/r2 wall for 55 s, walked to the tool and stood within a step of it from 90 s on; the
phone read "immediate" at 126.6 to 127.2 s with the camera at (-0.24, 2.07), which is taken
as the tool's place (good to perhaps 0.3 m: the touch was short). The laptop's session had
the tool steady at (0.8, 2.9), off its usual table.

| What | Value |
|---|---|
| The camera's map | one map throughout: no jump, no move, one loss of 0.6 s |
| The pin in the app | up at 80.7 s, 54.5 s after the camera began tracking, the user 2.6 m from it |
| The pin against the touched spot, replayed | 0.9 m off at 16 s, 0.6 m at 32 s, 0.4 m when it went up, 0.3 to 0.6 m from then to the end |
| The line-up's own figure for its error at the tool | 1.4 m at 16 s, 1.06 m at 32 s, 0.85 m when the pin went up: about twice what the error was |
| r1 and r2 as the line-up draws them | on a line 0.6 to 0.9 m from the one Salem paced and nearly parallel to it, which fits a walk along that wall |
| The headline | "Close" from the moment the pin went up, 2.6 m away: the plugin's "close" level, never "About N m" |
| The receivers' fits of the phone while it stood at the tool (16:55 to 16:58, the laptop's log) | (2.1 to 2.8, 2.3 to 2.5), 1.5 to 2 m from their fix of the tool, r1 loudest |

- **The flip is what was wrong.** Same room, same boards, same app code as the third search
  three hours before, where the pin followed the user.
- **The wait.** The pin stayed down until the line-up's own figure fell under half the way to
  it. `PinShareOfTheWay` is now 0.75: replayed (one look per document), the pin goes up 25 s
  after the camera's first pose where a half gives 56 s, 0.8 m off with the user 2.3 m from
  the tool. One search; the line-up's figure was pessimistic here and is not always (next
  point).
- **Not every stretch is good on the right map.** The second search of 17 November, replayed
  with x turned round, has the pin 0.3 m off when it goes up in its first stretch and 1 m off
  by that stretch's end; in its second stretch (47 s after a map move, pacing within a metre
  of the tool) the room's turn swings through half a circle and the pin stands up to 2.5 m
  off with the user at the tool while the line-up claims 0.8 m; at 0.75 a first pin also goes
  up there 12 s in, 2.0 m off from 4.2 m away (the line-up's own figure then: 1.75 m). Not
  fixed; `RecordedWalkTests` holds both stretches to no worse than this. The fits of a phone standing at the tool are
  themselves 1.5 to 2 m out (last row of the table), so a walk that never leaves the tool has
  little to line up with.
- **"Close" by the signal.** Against the touched spot in three stretches (this search and the
  second): the plugin's "close" or better is 100 % of readings within 1.2 m and still 85 to
  88 % from 1.2 to 3 m. The smoothed strength at -54 dBm or louder is 71 % within 0.6 m, 39 %
  from 0.6 to 1.2 m, 9 % from 1.2 to 2 m and none of 358 readings from 2 to 3 m. The camera
  view now uses that (`ArFinderTuning.CloseBySignalDbm`). **UNVERIFIED** for another phone,
  beacon or room. Once said, "close" holds down to -58 dBm (`CloseBySignalUntilDbm`): over
  the five recordings the reading then changes 45 times where one level gives 57.

## Sixth room test, 2026-11-18 (home room): 1.8 m off, on the right map

Test APK from `26b972c` (the pin from further away, "Close" at -54 dBm), installed 17:15.
Recording `walk-20261118-173238.csv` (project files, `ar-pin/walks/`), 171 s, 50 m walked
over about 4.6 by 5.2 m. The phone read "immediate" from 195 s with the camera at
(-0.67, 2.73), taken as the tool's place. Salem's account: the marker and arrow were off, "around
the right side of the TV", not near the tool, which lay in the middle of the room on the coffee
table.

| What | Value |
|---|---|
| The camera's map | one map throughout, no jump over 0.3 m |
| The pin in the app | up at 42.7 s, 10.5 s after the camera began tracking |
| The pin against the touched spot, replayed | 2.3 m off when it went up, 1.5 to 2.1 m from 45 s to the end; 1.76 m at the touch |
| The line-up's own figure for its error at the tool | 1.24 m when the pin went up, 0.6 m by 60 s, 0.33 m at the end |
| Where Salem stood | at the pin (0.2 to 0.5 m from it) for most of 54 to 190 s, 1.6 to 2.1 m from the tool |
| The phone's reading of the tool there | medians of -52 to -58 dBm over 8 s; -45 to -48 at the touch |
| The receivers' fix of the tool | (0.8 to 1.0, 2.4 to 3.05) in the recording; the table's spot S5 is about (2.0, 3.15) on the map as drawn now |
| Where the line-up puts the touched spot in the room | (2.5, 2.0); in the fifth test it put it at (1.2, 2.6), the tool not having moved between them by the laptop's log |

- **Two errors of about a metre.** If the tool lay at S5, the receivers' fix of it was 1.1 m
  off and the line-up 1.3 m off at the touched spot, in directions that added up. In the
  fifth test the same two errors mostly cancelled, so its 0.4 m was partly luck.
  **UNVERIFIED** where on the table the tool lay; the receivers had it within about 0.5 m of
  S5 until Salem carried it to the boards at 16:16 and put it back, and about a metre toward
  the x = 0 wall since, with every board's level 5 to 8 dB different (the laptop's log).
- **The line-up's own figure is not to be believed.** It fell to 0.33 m while the pin was
  1.8 m off. Its errors are not noise that averages out: standing at the tool in the fifth
  test the receivers placed the phone 1.5 to 2 m from it.
- **The phone's own reading did not rescue it.** At 1.8 m it read as loud as it does within a
  metre elsewhere (the "Close" level of -54 was passed many times: "Close" and "About N m"
  alternated four times), and nothing on screen led from the pin to the tool.
- **Placing the tool from the phone's readings along the camera's path does not work
  either.** A path-loss fit over the readings before the user reached the tool (exponent 2,
  1.5 or free, with and without a facing shadow), on this search, the fifth test's and both
  stretches of the second: 0.3 to 5.2 m from the touched spot, moving by metres from one
  half-minute to the next (throwaway script, 2026-11-18).

## The zone, 2026-11-18: what the circle and the meter can honestly say

After the sixth test Salem chose what the camera view should promise
([ADR 0009](../adr/0009-camera-view-leads-to-a-zone.md)): a zone that most likely holds the
tool, then the phone's own signal. What that rests on, all from the recordings in
`ar-pin/walks/` (project files), played on the room map as it is drawn now:

**The circle.** The three searches that ended with the phone on the tool (17 Nov 20:28, both
stretches; 18 Nov 16:52; 18 Nov 17:32), replayed through `WalkAligner` and the pin's rule, one
look per document, looks with a pin up before the touch:

| Search | Looks | Pin from the tool, median (max) | Inside the circle drawn then | Inside 1.5 m | Inside 2.0 m |
|---|---|---|---|---|---|
| 17 Nov 20:28 | 18 | 1.60 m (2.52) | 8 | 8 | 10 |
| 18 Nov 16:52 | 26 | 0.49 m (0.77) | 26 | 26 | 26 |
| 18 Nov 17:32 | 47 | 1.79 m (2.16) | 3 | 2 | 41 |
| Together | 91 | 1.68 m (2.52) | 41 % | 40 % | 85 % |

- The circle drawn until now (the line-up's own figure joined with a figure from the
  receivers' confidence) was largest in the search where the pin was best (1.55 to 1.9 m, pin
  0.5 m off) and no larger than 1.9 m where it was worst. Across the searches neither figure says which
  pin is good; within a search they change sign from one search to the next (the plan check's
  correlations, 2026-11-18).
- So the circle has a floor of 2 m (`ArFinderTuning.ZoneMetres`). **UNVERIFIED** beyond these
  three searches: the looks of one search are much alike, so this is about three samples, in
  one room with one phone. 2.5 m would hold every look: a circle 5 m across in a room 3.89 m wide.

**The phone's own reading of the tool**, against the camera's distance to the touched spot,
the same three searches (3,450 readings; the app's smoothed reading, about 8 a second):

| From the tool | Median | -54 dBm or louder |
|---|---|---|
| under 0.6 m | -52 dBm | 74 % |
| 0.6 to 1.2 m | -56 | 42 % |
| 1.2 to 2 m | -57 | 33 % |
| 2 to 3 m | -61 | 7 % |
| over 3 m (37 readings, one search) | -66 | none |

- **Loud means "within a few steps", not "within one".** And the level moves between
  searches: under 0.6 m the median was -53 in the fifth test and -46 in the sixth; at 1.2 to
  2 m, -61 and -55.
- **It cannot say warmer or colder.** Over every move of 0.5 m or more within 4 s in the
  fifth and sixth tests, the 3 s median of the reading moved the right way 318 times and the
  wrong way 317.
- **Metres from it were wrong.** The meter's text came from the tape measurement of
  18 October (-64 dBm at 1 m) and read "Under 1 m" for the two minutes the user stood 1.8 m
  from the tool in the sixth test.

**Also tried on 18 November, and dropped** (throwaway scripts):

- Matching the phone's four board levels against the tool's four along the sixth search's
  walk (the tool's levels from the laptop's log, r1 -74, r2 -65, r3 -62, r4 -69.5): the ten
  best matches were 1.2 to 2.6 m from the tool, and the middle of the best 15 % was 1.5 m
  from it, against 1.3 m for the middle of the whole walk.
- Refitting the four stands of the measuring walk against where Salem stood (each good to
  about 0.4 m): mean error 1.54 m with the model and the 6 dB loudness cap as they are, 1.6
  to 1.9 m with the exponent at 3.0, 2.5, 2.0 or 1.5 and the cap at 12 dB or none.

**What the view does now** (not yet walked): the arrow leads to the circle and the headline
counts to its line; inside it, or with the tool heard loudly, there is no arrow, the small
arrow over the pin goes and the beam fades, and the words are "Look around here"; the meter
says "Weak", "Strong: within a few steps" or "Right here". By the looks of the sixth search
(one per document, the circle at 2 m), the user would have been inside the circle from 52 s,
9 s after the pin went up, to the touch at 195 s but for two walks out of it (91 to 97 s and
138 to 148 s), with the tool up to 2.2 m from where they stood.

## Seventh room test, 2026-11-18 (home room): the first walk with the zone

Test APK from `895fc0e` (the zone), installed 18:08. Recording `walk-20261118-182237.csv`
(project files, `ar-pin/walks/`), 103 s, 30 m walked over about 2.6 by 5.3 m; the app's log
has no exception or assertion. The phone read "immediate" at 42.9 s with the camera at
(0.68, 2.86), taken as the tool's place, and again at 101.8 s. Salem's account: accurate, and
the arrow looks good, but inside the big circle there was no arrow at all and there should be
one; nearer the tool, with the small circle, it was very accurate.

| What | Value |
|---|---|
| The camera's map | one map throughout |
| The pin in the app | up at 31.9 s, 23 s after the camera began tracking, with the user 1.2 m from the tool and 1.6 m from the pin: inside the circle, so the view went straight to "Look around here" with no arrow |
| The pin against the touched spot, replayed | 1.1 m when it went up, 1.0 to 1.1 m until the touch 11 s later; 0.7 to 1.5 m over the whole search. Inside the 2 m circle in every look |
| The receivers' fix of the tool | (0.9 to 1.3, 3.0 to 4.0), confidence 0.32 to 0.61 |
| The phone's reading of the tool, whole recording | median -49 dBm within 0.6 m of it, -55 at 0.6 to 1.2 m, -56 at 1.2 to 2 m, -62 at 2 to 3 m (before the first touch only: -47, -54, -53, -64; the validating agent's figures) |
| After the touch | the pin is the touched spot with its half-metre circle, and the arrow led to it; the headline changed between "Look around here" and the distance eight times in 25 s (68.6 to 93.4 s), from the reading crossing the loud level and the phone crossing the small circle's line (not told apart here) |

- **The circle held the tool.** One search; it says nothing new about how often it will.
- **In a room as wide as the circle, the user is inside it from the start,** so an arrow that
  only leads to the circle never shows. The arrow now goes on inside the circle to its middle,
  worded as "the best guess", and stops a metre from it (`ArFinderTuning.ArrowStopsMetres`,
  **UNVERIFIED** as a number): nearer than the pin's own error the direction says nothing, and
  that last metre is where the sixth test's user was held.
- **How wrong that arrow is.** The bearing to the pin against the bearing to the touched spot,
  by the camera's distance to the pin, median (90th percentile), the validating agent's
  figures from the recordings (its own scripts, 2026-11-18):

  | Search | 2 to 3 m from the pin | 1 to 2 m | under 1 m |
  |---|---|---|---|
  | Fifth (16:52) | 7° (8°) | 13° (16°) | 78° (125°) |
  | Sixth (17:32) | 44° (56°) | 88° (156°) | 110° (171°) |
  | Seventh (18:22) | 22° (27°) | 40° (49°) | 43° (54°) |

  So inside the circle the arrow is a rough side of the room, not a direction, and in the
  sixth test it was a quarter turn off. It is there because Salem asked for it, and it is
  worded as a guess; the agent's own advice was to stop it at 2 m.
- **Heard loudly from outside the circle, there is no arrow.** The reading then says the tool
  is within a few steps of the phone, and the circle's middle is 2 m off or more: in the
  second search's second stretch the user stood 0.3 to 0.9 m from the tool with the pin 2.2
  to 2.6 m away (the plan check's figures).
- **A loud signal no longer changes the headline for a spot the phone touched.** The touched
  spot says more than "within a few steps". **UNVERIFIED** how much of the flicker above it takes away.
- **The wait for the pin.** A pin next to the user had to be likely within 0.8 m at the tool,
  set when the pin was a spot. For a 2 m circle that is stricter than the promise. At 1.2 m
  (`PinNearMetres`), replayed over the six stretches of the five searches: 15.9 s instead of
  29.9 (first search), 13.5 instead of 24.7 (second, first stretch; 0.24 m from the tool
  instead of 0.30), 14.0 instead of 23.0 (this search; 0.34 m instead of 1.11); unchanged at
  12.0, 25.0 and 10.4 s in the other three. At 1.5 the fifth test's pin goes up at 16 s,
  0.95 m off; at 2.0 at 12 s, 3.7 m off, so 1.2 keeps a margin. The table in "The zone" above
  was made with 0.8. **UNVERIFIED** beyond these recordings.

## Eighth room test, 2026-11-18 (home room): no pin at all, because the receivers were unsure

19:43 to 19:45, APK from `a63557c`. Recording `walk-20261118-194356.csv`, kept as
`Tests/EditMode/Walks/home-room-2026-11-18-1943.csv`. App log clean.

**What Salem saw:** no circle and no arrow until he held the phone to the tool; the view said
the receivers couldn't say where, and the meter said "Weak" at the start and grew as he walked.

**What the recording says:**

- One camera map, tracking from 24.7 s. The view showed "no pin, tool vague" from then until
  the touch at 83.4 s: 59 s with nothing to follow.
- The receivers' confidence for the tool was 0.15 to 0.25 in all five documents (four boards
  each). `ToolPin.Check` refused a pin under 0.3, the map's line for "roughly". Over the
  searches the tool's median confidence has sunk: 0.75, 0.80, 0.50, 0.33, 0.46, 0.40, and now
  0.23. The laptop's log has three boards reading within 2 dB of each other (about -61 to
  -63 dBm) since the tool's board pattern changed at about 18:34, which no single spot explains.
- The place itself was no worse than before: (0.92 to 1.12, 2.57 to 2.76) against a touched
  spot at (1.74, 2.40) in the room's frame, 0.7 to 0.9 m.
- Replayed without the refusal, the pin goes up at 35.6 s, 11 s into the walk and 1.44 m from
  the tool, and is 0.70 to 1.14 m from it in every later look before the touch: inside the 2 m
  circle throughout.
- The phone's own reading of the tool before the touch, by distance from the touched spot:
  median -54 dBm under 0.6 m (54 % of 123 readings at -54 or louder), -54 at 0.6 to 1.2 m
  (53 % of 104), -56 at 1.2 to 2 m (42 % of 181), -65 at 2 to 3 m (16 % of 89). So "Weak" at
  the start was the phone 2 to 3 m from the tool, as the rule intends; it is not a reading of
  the receivers.

**What changed:** a low confidence no longer refuses a pin in the camera view (ADR 0009,
point 6). The confidence never said which places were off (above, "The zone"), and the circle
is already the width the searches say a pin is good for. `ArFinderIssue.ToolVague` and its
words are gone; the room map still says "Somewhere in the room" under 0.3.

**The receiver side, reviewed the same evening** (two review agents on the code at `a63557c`,
and the laptop's own log; nothing changed on the boards or the laptop, which runs `85d7678`,
the same service logic):

- **Delay.** A board sends the median of one second of readings (`receivers/esp32/src/main.cpp`);
  the service takes the median of the last 4 s of those and fits once a second (`track.ts`),
  so the readings behind a written place are about 3 s old. The dot then moves a tenth of the
  way to each new fit per second unless the fit is a metre or more away twice running, so a
  shift under a metre takes 10 to 20 s to show. The first document came 1 to 1.4 s after the
  boards first heard the phone in three searches (laptop's log): there is no warm-up.
- **The 1 to 2 m is not the delay.** The service reviewer ran the real `locate()` on simulated
  readings with a perfect model and 6 dB of per-board shadowing: median error 1.2 m, 85 %
  inside 2.0 m, the same as the room (assumed model; scripts not kept in the repository).
  Published figures for signal strength with three to six anchors in rooms of about 30 m²
  are 1.3 to 1.7 m (https://arxiv.org/pdf/2005.01877v2.pdf) and 1.5 m, about 1 m when the
  three advertising channels are combined (https://mdpi.com/1424-8220/24/2/376). **UNVERIFIED**
  here: the papers were read by the reviewer, not checked line by line.
- **The confidence can't tell a good place from a bad one**, in that simulation either
  (correlation -0.1 to 0.1): with the loudness fitted too, four boards leave one spare
  reading, and one board's bias (a body, a door) goes into the place unseen.
- **A three-board place reads surer than a four-board one** (`locate.ts`, `NothingSpare`
  0.65 times coverage 0.75: about 0.49 against today's 0.14 to 0.24 with four). Not changed;
  the camera view no longer leans on the figure.
- **Dropouts.** r1 (18:28) and r4 (18:55) each went silent for about a minute. In the
  firmware a board that loses Wi-Fi drops its readings, tries a manual rejoin only after 30 s
  and restarts after 120 s (`service_link.cpp`, `main.cpp`). **UNVERIFIED** that this is what
  happened; a board's serial log would say.
- **Offered, not done:** setting the tool's beacon to one advertising set per channel
  (`docs/setup/ble-beacons.md`, "Optional"), which the service already counts separately; a
  shorter Wi-Fi rejoin on the boards; the report's POST off the main loop.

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
