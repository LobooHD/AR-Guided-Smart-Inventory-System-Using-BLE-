# Changelog

All notable changes to this project go here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Add your change under **Unreleased** in the same pull request as the code.

## [Unreleased]

**Phone: page titles stay put.** On a tool's page and the check screen, the title sits above the scrolling part with a thin line under it, so it no longer half-scrolls under Back.

**Login fields and tick boxes fixed, and Arabic lines no longer double spaced.** On the Windows build
the field labels sat to the left of their boxes (the runtime theme's base field is a row, and
`Theme.uss` never said otherwise), the password box was squeezed beside "Show", and the "Keep me signed
in" and "Damaged" boxes didn't show (unticked, the box was a dark square with a #34363B edge on the
#1C1D20 card, about 1.4:1, and the runtime theme can address the box by its name, `#unity-checkmark`,
which outranks class-only rules). Text fields (`.gp-input`) now have their label above a full-width box;
the password box takes its row with "Show" beside it (`.gp-field-row`); toggles (`.gp-toggle`, toggles
only) are one 48 dp row with the words on the left and a 20 dp box on the right, light grey edge when
off, lime with a dark tick when on. Arabic: the Advanced Text Generator takes a line's height from the
font file, and Noto Sans Arabic's lines are 2.1 em against about 1.2 em for Latin, so Arabic replies
looked double spaced and Arabic rows in Chats grew. The fallback font is now Noto Sans Arabic UI (same
design, UI metrics, 1.36 em; from github.com/notofonts, OFL); **GP > Set Up Arabic Font** makes its
asset, replaces the old "NotoSansArabic SDF" in the fallback list and deletes it, and caps the asset's
line height at 1.35 times the Latin font's (a no-op for this font). Chat rows stay 54 dp high for Arabic
names, and the name sits on the bottom of its line so no gap opens above the day. **Not compiled in
Unity; the setup must be run again on the PC.**

**Arabic reads properly in the app, and the chat screen is tidier.** Arabic letters showed one by one,
unjoined, in the wrong order (UI Toolkit's standard text generator can't shape Arabic). The app now
uses UI Toolkit's Advanced Text Generator (ICU and HarfBuzz): "Enable Advanced Text Generator" is on in
`ProjectSettings/UIToolkitProjectSettings.asset`, and `-unity-text-generator: advanced` is set on
`:root` in `Theme.uss` and the runtime theme. Noto Sans Arabic (SIL Open Font License, in
`Assets/_Project/Fonts` with `OFL.txt`) is added as a fallback font, so Latin text keeps its font; the
Editor menu **GP > Set Up Arabic Font** (or `-executeMethod GP.Editor.ArabicFontSetup.Run`) makes its
font asset, a `PanelTextSettings` asset with it first in the fallback list, and points the panel
settings at both and at ICU's data. Arabic questions, replies, list items and chat names are set right
to left and aligned right (`TextDirection`, unit tested: the first letter decides); typing Arabic in
the box does the same. `code` in replies is now lime text instead of a tint (the advanced generator
doesn't draw `<mark>`). Chat screen: no assistant name above each reply (like the dashboard); a
paragraph's gap between the parts of a reply (paragraphs, lists, headings, code), with the items of one
list closer together (`ChatBlock.Group`, unit tested); "Thinking…" sits one normal gap under the
question; in Chats each row has a "⋯" button (48 dp) that shows Delete under the name, which still asks
first; a long chat name in the top row ends in "…" and keeps clear of "Chats" and "+". **Not compiled in
Unity, not checked on a phone; the font asset must be made once in the Editor (GP > Set Up Arabic
Font) and committed.**

**Phone screens tidied after a look on a Galaxy S23 Ultra.** The assistant's suggested questions are
proper pills again instead of ovals (UI Toolkit draws an oval when the corner radius is more than half
the height, so pills now have a fixed height and half of it as radius; the same fix for the meter
fill and the chat bubble). The coloured dots on Home and in the lists keep their round shape next to
long text. Search on Equipment and Find is one full-width box with "Search tools" inside it, no label
beside it. Long tool names in the lists wrap onto a second line instead of ending in "…". The tab and
its page are both called "Find" (was "Tracking" and "Find a tool"). Back is a light "Back" with a small
drawn arrow, no box. On a tool's page the buttons sit in a bar at the bottom with a thin line on top:
Borrow (or Return) across the bar, Find and Check with camera side by side under it, and the page
always scrolls far enough to show its last card above the bar; the note box says "What did you
notice?", and the "Damaged" box sits on one row with its words. The check screen uses the same bottom
bar and leaves the usual gap above the camera picture. The assistant's top row is "Chats" on the
left and a round "+" for a new chat on the right (it used to say "New chat" and "New"). Layout and
wording only. **Not compiled in Unity, not checked on a phone yet.**

**Check alerts on technicians' phones.** When the assistant labels a maintenance check "Needs a look"
or "Not sure", technicians and admins can now get a phone notification. Tapping it opens that check:
the photo that was sent, the label and any technician's note (the check screen now has a "look at a
sent check" mode, with no camera). If the app is open when an alert arrives, a small banner slides in at
the top with the tool and one line; tapping it opens the check, and it goes away by itself after about
6 seconds. Right after a technician or admin signs in, Android 13 and newer asks once whether the app may
show notifications; a "no" is not asked again. Alerts come in a "Maintenance checks" notification
channel. Signing out turns alerts off for that phone. Employees are never signed up. The phone keeps one
registration per installation in `pushTokens/{uid}_{device}` (uid, token, platform, updatedAt), written
again when Firebase hands out a new token; the server that sends the alerts is a separate change. Needs
the Firebase messaging package (`com.google.firebase.messaging-13.17.0.tgz` in `ThirdParty/`); without
it the app runs as before, with no alerts. New in Core, unit tested: `PushDevice`, `PushPolicy`,
`CheckAlert`, `PushSession`. Demo backend: `NullPushService` (no alerts in the Editor).
**Not compiled in Unity, not tested on a phone.**

**Assistant chat in the phone app.** A fourth tab, Assistant: the same private chats as the
dashboard's Assistant page (`aiChats/{uid}`). Replies are plain text with the assistant's name above
(`aiProfiles/{uid}.assistantName`, "Shelfinder" by default), questions sit in a soft bubble on the
right, and under a question with no reply a quiet line shows what the assistant is doing
(`aiChats/{uid}/live/now`), "Waiting for connection" while offline, or after 10 minutes "No reply." with
Try again. "Chats" opens the list (New chat, the day of each chat, Delete with a confirm; the old single
chat is "Earlier chat"). A new chat greets the person and offers three questions for their role. When the
heartbeat is older than 90 s: "The assistant is offline. It will answer when it's back." The list follows
the newest message only when already at the end, and the box rises above the keyboard. New in Core, unit
tested: `AssistantChat` (grouping, titles, waiting, heartbeat, words) and `ChatMarkdown` (bold, italic,
code, lists, headings to UI Toolkit rich text, with every `<` and `>` of a reply escaped). Demo backend:
`InMemoryAssistantRepository` answers after about two seconds. **Not compiled in Unity and not run on a
phone yet; Arabic text is not shaped (UI Toolkit's standard text generator).**

**Live camera check: lighter on the phone, no freeze on Live.** From the phone optimisation review
(2026-12-12). The detector is made ready in the background two seconds after Home shows (model file read
off the main thread, then its first pass a few layers a frame, fewer when a frame runs late), so the first
tap on Live finds it ready. The camera starts as the check screen opens instead of after the tool's name
and instructions have loaded. The detector slows as the phone warms (Android thermal status and headroom:
10, 5, then 2 a second), drops to 2 a second after 20 s with nothing in view, and the camera stops after
90 s in which nothing happened (tap the picture to go on). No new array per result (was 168 KB each).
The `[live-perf]` line now also carries frame times with a stutter count, the thermal status and headroom,
and the battery's charge counter and current. New in Core, unit tested: `LivePowerPolicy`, `LiveIdle`,
`WarmUpPacer`, `FrameStats`. Switches: `InferenceToolDetector.LayersPerFrame` (off),
`MaintenanceCheckScreen.PauseWhenIdle` (off until Salem decides), `AppBootstrap.WarmDetectorAfterSignIn` (on).
**Not compiled in Unity and not run on a phone yet.**

**Live camera check in the phone app.** The maintenance check screen has a Photo / Live switch.
In Live, the drill detector (YOLO26 nano, our own ONNX) runs on the phone's GPU through Unity's
Inference Engine and draws a box with its score ("Drill 94%") around the tool on every frame it can.
Once the whole tool is in view and held still for 1.2 s, the app sends one photo for the damage check
by itself, and sends no other until the tool leaves the view or the person taps Check again. The
detector only says where the tool is; the condition still comes from the workshop PC. The model file
is copied in on the build PC (`Assets/_Project/Resources/Detector/drill.onnx`, git-ignored). Without the
package or the model the Live button says why and the photo check works as before.
New: `ToolDetection` / `LiveCheckGate` (Core, unit tested), `IToolDetector`, `GP.Detection` assembly.
Unity's Inference Engine 2.2.2 (the version Unity 6000.3 ships with) is added to the project. On the
workshop PC the project compiles with it, and on 3 drill photos the app's boxes overlap the trained
model's own boxes by 99.6-99.8% (`CoordOrigin.TopLeft`), at about 3.3 ms a frame on the RTX 5090.
The phone camera's rotation and the phone's speed are **unverified** until the phone test.
Speed work from the latency review: a warm-up run, the input side read from the model file, a 60 fps
redraw while live, a detection only on a new camera picture and slower when nothing is in view, the live
photo made on the GPU and encoded off the main thread, a speed label ("38 ms (6) · 640 px · 19/s") and a
`[check-latency]` log line per check. Two switches stay off until measured: the centre-square detector
input (`SquareOnly`) and sending only the tool's crop to the PC (`CropLivePhoto`).
Fixes from the code review: a mode switch or Check again can no longer start a second camera or let an
older send's answer overwrite the screen; a failed live send says so instead of "Checked"; the caption
moves inside the box near the top of the preview; holding still is measured from where the box settled,
so a slow drift no longer counts as still; the detector is freed only after a frame on the GPU finishes.
After Salem's first phone test (accurate from the side, less so from behind, above and below; a
jumpy box; a 1-5 s freeze when switching to Live; heavy battery use): the drawn box is smoothed
(One-Euro filter, held through a missed frame or two); the detector runs at most 15 times a second
(4 when nothing is in view, 5 after a send) and the screen redraws at 30, not 60; switching Photo/Live
keeps the camera running; the detector's first run (which builds its GPU programs) is done a little
each frame from the moment the check screen opens instead of all at once; leaving the app stops the
camera and detector; the phone logs `[live-perf]` lines (load and warm-up time, first box, results a
second, p50/p95 ms, battery) every 5 s; and `GP > Build Release APK` (or `-release`) makes a release build.

**Bluetooth beacons replace the RFID chips.** Each tool carries one DFRobot beacon
broadcasting iBeacon (project UUID, major 1, a minor per tool), set up with "Run in RAM" and
never burned. Holding the phone next to a tool opens its page, Home lists "Tools near you", and
on a tool's page the beacon's signal finishes the last metre.
[ADR 0004](docs/adr/0004-ble-beacons-for-proximity.md), [ADR 0005](docs/adr/0005-beacons-replace-rfid.md)
(supersedes ADR 0002).

### Added
- Phone app: "Check condition" on every tool's page opens a camera screen. The person takes a
  photo (shrunk on the GPU to at most 1600 px, sent as JPEG under 700 KB), and the screen follows
  the assistant's label live: Looks good, Needs a look (with what it saw) or Not sure, plus the
  tool's maintenance instructions and, once written, the technician's note. The Editor demo labels
  every check "Not sure" (no assistant there). Not yet built or tried on a phone; 141 core tests.
  The camera (WebCamTexture) and JPEG encoding need Unity's built-in Audio and Image Conversion
  modules, which are now switched on.
- Dashboard: Maintenance checks page. Checks that need a technician ("Needs a look" or "Not sure")
  with the photo, the assistant's label and what it saw, the tool's maintenance instructions, and
  a note the technician writes and can edit. Technicians set each tool's reference photo and
  instructions there, and can send a check from the dashboard until the phone app has its screen
  (photos are shrunk to JPEG under 700 KB in the browser). The sidebar shows how many checks wait,
  a notice appears when a new one needs review, and a desktop notification too once the browser
  allows it. Hosting CSP now allows `blob:` images for the photos. 163 dashboard tests; run end to
  end on the emulators with the service and a stand-in model.
- AI assistant: labels maintenance checks. It compares the person's photo with the tool's
  reference photo using the bench's measured instructions; the code maps the answer to good,
  attention or unsure, and anything unclear (no reference, unreadable answer, model down) is
  unsure, never good. Checks share the one-at-a-time queue with questions (71 service tests; run
  end to end on the emulators with a stand-in model).
- Maintenance checks, database part (the HoD's workflow, relayed by Salem 2026-12-12): rules and
  tests for `aiReferences` (a tool's good-condition photo and maintenance instructions) and
  `aiInspections` (a person's photo, the assistant's label good / attention / unsure, the
  technician's note). The label never changes a tool's condition and checks cannot be deleted.
- Research note `docs/research/2026-12-12-drill-detector-v1.md`: first drill detector (YOLO26n).
  In places it never saw it finds 72 of 92 drills at confidence 0.25, all misses in one cluttered
  place; no false box on no-drill photos; 5 ms per image on the PC. Not yet exported for the phone.
- Research note `docs/research/2026-12-12-drill-photos-and-damage-check.md`: the two drill photo
  batches (779 photos) and the damage check on the first: 271 of 273 damaged flagged with a
  reference photo, no good photo flagged; naming the faults made it worse.
- The Portable Power Drill, the one real tool so far (Salem, 2026-12-11), is in the sample data
  (`eq-power-drill`, in storage, good, kept in "middle of the room", no beacon linked yet) and in
  the phone app's demo data.
- `npm run add-tool -- eq-power-drill` (in `firebase/`): adds one tool from the data file to a
  database that already has data. It never changes a tool or place that exists, and running it
  twice changes nothing. Emulators by default; a real project needs the same switches as the seed.
- AI assistant: answers "where is this tool" with the place assigned to the tool, not a tracked
  position (Salem's decision, 2026-12-11). It no longer reads the receivers' positions, room plans
  or beacon links, and the rules no longer let it. This replaces the place names built from room
  plans and the `places.json` file, both removed before release.
- Dashboard: admins assign a tool to a place from the tool's panel ("Kept in"). The list offers the
  nine fixed places and creates one the first time it is used.
- AI assistant: Salem's nine place names (middle of the room, four walls, four corners) are built
  from each room's plan in the database, so no places file is needed and the names follow the
  receivers if they move. `GP_AI_PLACES` still overrides them (79 service tests).
- AI assistant, after the second run with the real model: a restart no longer sends answered
  questions to the model again; the heartbeat says `degraded` when the model is down and the
  dashboard shows "Model not responding"; a question about a real tool and a missing one answers
  for the real one; more than three tools gets "ask about up to three" (71 service tests).
- AI assistant: answers for up to three tools in one question, asks "which one do you mean" when a
  question fits several tools, and says when a tool is not in the inventory (65 tests). First run
  with the real model: `docs/research/2026-12-11-ai-service-first-run.md`.
- Dashboard: an Assistant page. It shows whether the AI on the PC is running (from its heartbeat;
  "Not running" after 90 seconds of silence) and a private chat where a technician asks where a
  tool is and reads the answer. 14 new tests (146 in all).
- AI, stage 2 (service): `ai/service`, the assistant that runs on the PC. It signs in as its own
  account, keeps a heartbeat in `aiStatus/assistant`, and answers "where is this tool" questions
  from `aiChats` with one of the fixed place names in `places.json`, never coordinates. The model
  only picks the tool; code writes the sentence. JSON-lines log. 52 tests with a stand-in model,
  and one end-to-end run against the emulators. Run guide: `docs/setup/ai-service.md`.
- The seed creates the assistant's sign-in (`ai-assistant`, no profile); set `SEED_AI_PASSWORD` on
  a real project.
- CI: jobs for `ai/service` and `receivers/service` (the receivers service had none).
- AI, stage 2 (rules): the assistant's own account in the Firestore rules. Fixed uid `ai-assistant`
  with no profile, so it can read tools, beacons, places, positions and rooms but can't issue, return
  or edit anything; a heartbeat document `aiStatus/assistant`; private chats
  `aiChats/{uid}/messages` where people write questions and the assistant writes one answer per
  question. A collection-group rule and index let the assistant, and nobody else, watch all chats
  for new questions. 17 new rules and seed tests (361 in all), including the attacks on the new account.
- Research note `docs/research/2026-12-11-ai-bench-second-run.md`: second bench run on the PC. With a
  good reference photo the model called 0 of 73 damaged drill photos good (61 of 73 without one);
  the BCC950 turns through Windows DirectShow relative pan and tilt.
- AI, stage 1: a bench test kit for the local model (`ai/bench`), to run on the PC before
  anything is built on Qwen3.8 27B. Five tests with a go or no-go: 100 scripted tool calls, 100
  second-look choices, two photos in one request, a damage test on our own shelf photos, and
  time to the first word. Every question and answer is logged. Plus `camera_probe.py`, which
  reports what the shelf camera's motors, zoom and focus can do from the PC. Tested against a
  stand-in model server (83 tests, in CI). The damage test can show each photo after a reference
  photo of the good tool, name what counts as damage, and report per scenario. First run on the
  PC on 2026-12-11: tool calls, second look, two photos and speed passed; the damage test did
  not (`docs/research/2026-12-11-ai-bench-first-run.md`).
  [ADR 0010](docs/adr/0010-local-ai-on-the-pc.md) (proposed), `docs/setup/ai-bench.md`.
- App core: finding where the room is in the phone's AR session from nothing but walking
  ([ADR 0008](docs/adr/0008-ar-pin-on-the-tracker.md)). The
  camera's own path is laid over the receivers' track of the phone (`WalkAligner`): each fit is
  matched with where the camera was over the seconds the fit was made from, the clocks are lined
  up without ever being compared (`ClockOffset`), and the pull of the phone's facing on the fits
  is fitted along with the turn and the shift. Simulated only: about 1 m off after 12 s of
  walking, about 0.6 m after 30 s, and it says how sure it is. 83 new core tests.
- App core: what the camera view shows while finding a tool (`ArFinderSession`): it watches
  where the receivers place the tool and this phone, lines the room up as the user walks, and
  says what to draw: "walk a few steps", a pin with a circle as big as its own doubt, how far
  and to which side, "close" when the phone's own signal should lead, "you've reached it" when
  the phone is held to the tool (camera or no camera, and for a few seconds after), and why
  there is no pin when there is none. A camera that loses its place or re-places its map starts
  the line-up again; a blink of it, or the lens covered against the tool, does not. The spot
  where the phone touched the tool becomes the pin once the reading has held for a second, and
  is let go when the receivers then place the tool elsewhere. Every threshold is in one file
  (`ArFinderTuning`), all of them first guesses. A search can be written down line by line
  (`WalkTraceWriter`) and played back through the alignment in a test, so walks recorded in a
  real room can replace the simulation's guesses. 155 new core tests, among them 288 simulated
  walks with the camera and the network misbehaving.
- App: "Find with camera" on a tool's room map opens the camera view
  ([ADR 0008](docs/adr/0008-ar-pin-on-the-tracker.md)): the camera picture with a pin over the
  spot where the receivers place the tool (a beam on the spot, a circle on the floor as big as
  the pin's own doubt), and an arrow ahead of the camera that points along the floor at the pin
  and glows and beats harder the stronger the phone itself hears the tool's beacon. The user
  only walks: nothing to print, tap or turn on the spot. The view says in words what it is
  waiting for, and "You've reached it" at the tool with "Open this tool". Where it can't run,
  the user stays on the room map: the button isn't offered on a phone without ARCore or one
  that can't broadcast, and a refused camera gets a sentence and the way back. A camera map
  that ARCore re-places is noticed by anchors dropped along the walk (`MapJumpWatch`) and
  starts the line-up again. The test APK writes every search to the phone
  (`Android/data/com.gp.maintenancear/files/walks/`) for playing back in tests. New assembly
  `GP.AR`; the scene's AR objects come from **GP > Build Main Scene**, and the committed
  scene has been rebuilt with it. ARCore and its depth feature are now Optional in the build
  (`ARCoreSettings.asset`; they were Required), so the app installs on a phone without them.
  Compiled in Unity 6000.3.0f1 with no errors or warnings on 2026-11-17, where the scene was
  rebuilt, and built into a test APK on the PC the same day. First run in the home room the
  same evening: the pin stood about a metre from the tool, which is the receivers' fix of the
  tool and not the line-up (`docs/research/2026-11-17-ar-walk-alignment.md`). That run showed
  the marks watching for ARCore moving its map had never worked and tripped an assertion in AR
  Foundation; they are now asked of the anchor manager, and in the second search that evening
  they caught one move of the map. That search, with the phone held against the tool twice,
  showed the pin going up too early: it stood 1.1 to 1.5 m from the tool with the user next to
  it. A pin now goes up only once the line-up is likely within 0.8 m at the tool when the user
  stands near where it would be, and within half the way to it from further off (2.5 m at
  most, the way counted short by that likely error); one that is up stays up as before. Played
  back, the pins of both recorded searches then go up 25 to 32 s into the walk instead of 8 to
  12 s, 0.1 and 0.3 m from the tool in the second (`RecordedWalkTests`, recordings in
  `Tests/EditMode/Walks/`). A fault while a map mark is asked for now counts as a refusal
  instead of being thrown again every frame, and a mark still awaited when a search ends no
  longer holds up the marks of the next.
  A third search on 18 November showed the pin drawn where the user walks, not at the tool:
  in all three recordings the receivers' track of the phone moves only 0.34 to 0.64 as far as
  the phone and the camera's path explains 16 to 48 % of it, so the line-up has little to go
  on. Not fixed; see the research note, "Third room test".
  A measuring walk the same day found why: the home room's map was laid out mirrored (r1 and
  r2 the other way round from the real wall), and the camera view can turn and shift a room
  but not flip it. With the map flipped, the walk's line-up puts r1 and r2 0.3 to 0.8 m from
  where the phone stood under them. The fix is the room's map on the laptop, not the app;
  research note, "Fourth room test".
  The first search on the flipped map (18 November, 16:52) put the pin 0.4 m from the tool
  with the user 2.6 m away and kept it within 0.6 m to the end, with no reset of the camera's
  map. It also took 54 s to come up and said "Close" from 2.6 m. So a pin now goes up from
  further away once it is likely within three quarters of the way (was half): replayed, 25 s
  into that search instead of 56 s, 0.8 m off with the user 2.3 m from the tool. And "Close"
  by the phone's own signal needs -54 dBm or louder (and holds down to -58), not the plugin's
  "close", which read from 2 to 3 m away 85 % of the time.
  The four recordings are played in `RecordedWalkTests`, the earlier ones with x turned round
  as the room is drawn now. Research note, "Fifth room test".
  A second search on that map the same evening had the pin 1.8 m from the tool throughout,
  with the line-up claiming 0.3 m: the receivers' fix of the tool and the line-up were each
  about a metre off and added up. Not fixed; research note, "Sixth room test".
  After it Salem chose what the view promises ([ADR 0009](docs/adr/0009-camera-view-leads-to-a-zone.md)):
  a zone, not a spot. A pin the receivers placed now has a circle of at least 2 m, which held
  the tool in 85 % of the looks of the three searches that reached it (1.5 m: 40 %); the
  headline counts the metres to the circle; inside it, or with the tool heard loudly, the
  arrow goes, the pin's small arrow goes and its beam fades, and the view says "Look around
  here". The meter says "Weak", "Strong: within a few steps" or "Right here" instead of
  metres, which read "Under 1 m" from 1.8 m away. Nothing says where the tool "is", only
  where it most likely is. Research note, "The zone".
  Walked once that evening: the tool was inside the circle throughout, about a metre from
  its middle, and no arrow ever showed, because the pin went up with the user already inside
  a circle as wide as the room. So the arrow now goes on inside the circle to its middle,
  called "the best guess", and stops a metre from it (none while the tool is heard loudly
  from outside the circle); a spot the phone touched keeps its arrow whatever the signal says; and a pin next to the user goes up once the line-up is
  likely within 1.2 m at the tool (was 0.8, set when the pin was a spot), which replayed
  brings three of six recorded stretches' pins up after 13 to 16 s instead of 23 to 30 s.
  Research note, "Seventh room test".
  A second walk had no circle and no arrow until the phone touched the tool: the receivers'
  confidence stayed at 0.15 to 0.25 and the view refused a pin under 0.3, with the place
  itself 0.7 to 0.9 m from the tool. A low confidence no longer refuses a pin in the camera
  view; the circle is what says how far to trust it, and the room map's line for such a tool
  says the receivers can't say where in the room it is, not that it "isn't placed". Research
  note, "Eighth room test".
- Locating: the setup page and README name each board's corner (from the door looking in: r1
  front-left, r2 front-right, r3 back-right, r4 back-left) instead of "clockwise from the
  door", which reads either way round and gives a mirrored map when read the wrong way.
- Locating: a phone's document also says when it was written on a clock that never steps
  (`sentSteady`, `run`), how far back a fit looks (`windowMs`) and what each fit was made from
  (`b`: every board's signal and its age); a room's plan carries the boards' heights (`y`) and
  `toolHeight`. All for the AR finder.
- Locating: a phone's `toolPositions` document carries `track`, its positions over the last 8 s
  before the map's smoothing, with their times and confidence, and `sentAt`, written every 2 s
  while it moves and every 4 s while it stands (up to 30 writes a minute per open app), so the
  app can line the room up with its AR tracking without the map's smoothing delay. A listener
  that misses one write still gets every position from the next.
- Locating: a tool's beacon can broadcast one advertising set per channel (majors 1, 38 and 39,
  same minor, `docs/setup/ble-beacons.md`); the service counts each board's least-faded channel and
  the phone treats the three as the one tool (`BeaconTwins`). A beacon with one set works as before.
- Receivers find the locating service by itself: it broadcasts "SHELFINDER 1 <port>" on UDP 8788
  every 2 s and the boards report to the sender, so a new laptop address needs no reflash.
  `SERVICE_URL` stays as the fallback; `DISCOVERY=0` / `SERVICE_DISCOVERY 0` turn it off.
- Receivers: `BOARD_ADVERTISE 0` in `config.h` makes a board listen only, and the setup page shows
  how many adverts per second each board catches (about 10 at best from a 100 ms beacon, as a board
  scans one channel at a time), to measure what the board's Wi-Fi and its own
  advertising cost the scan.
- Locating: boards' mounting heights. A receiver in `rooms.json` can have `y` (metres above the
  floor) and a room `toolHeight` (default 1 m), set through `PUT /rooms/{id}`; the service then
  matches each signal against the straight line up to the board instead of the floor distance,
  so a tool under a board high on the wall is no longer pushed away from it. Board-to-board
  calibration uses the height difference too. Rooms without heights behave as before, and a
  setup-page save keeps the heights.
- The boards measure the room themselves. Each receiver also broadcasts as a beacon (major 3,
  minor = its number), so the boards hear each other; the service calibrates the boards once in
  a taped room (`boards` in `rooms.json`) and then, for a room on `"layout": "auto"`, sets its
  width, depth and corners from the boards' signals every half minute (`GET /layout`), good to
  about a metre. Nothing to tape at a venue: boards high in the corners in order, r1 front-left
  then clockwise. The setup page has the switch; a taped layout still wins when there is time.
- Dashboard: the Tracking page says when nothing has been written for two minutes (the service
  is down, not the tools), and each plan says when its boards measured it and when their signals
  don't make a rectangle. App: a phone that can't broadcast is told so on the tool's page.
- Receiver firmware: a board that can't get back on the Wi-Fi for two minutes, or whose reports
  the service hasn't answered for two minutes, restarts itself instead of staying wedged.
- App: the phone broadcasts as a beacon itself while it listens for the tools (project UUID,
  major 2 for a person, a minor each installation picks once and keeps), so the room's fixed
  receivers place the person on the room map like a tool. Non-connectable; Android 12+ asks for
  `BLUETOOTH_ADVERTISE` in the same prompt as scanning, and a phone that can't broadcast scans
  as before.
- Agent memory: `AGENTS.md` is the first file any agent reads. It points to `MEMORY.md` (confirmed
  facts and decisions, each with its source), this changelog and `docs/research/`, and sets the rules:
  update the changelog and memory after each change, record research notes, write only verified facts
  and mark the rest UNVERIFIED. `CLAUDE.md` points to it.
- App: a tool's tracking page shows where the room's receivers place it, live: a map of the
  room seen from the door with the boards and the tool's dot (its halo grows when the fix is
  vague, grey once it is over two minutes old), and "About 1.2 m from the left wall, 1.6 m in
  from the door", with the dashboard's words for confidence and age. The card only shows at a
  site with receivers. Reads `toolPositions` and `rooms`. This is how a tool is found now
  ([ADR 0007](docs/adr/0007-room-map-instead-of-ar-arrow.md)): the AR arrow, the printed marker
  it needed and the turn-on-the-spot beacon search are gone; the beacon's own signal still
  finishes the last metre.
- Receivers service: a room is measured and laid out on the day, not in a file beforehand.
  `http://localhost:8787/setup` (laptop only) takes the room's width and depth and which board
  sits in which corner, with live signal bars to tell the boards apart; the service uses the
  layout from the next second, saves it to `rooms.json`, and republishes the plan the dashboard
  draws.
- Fixed receivers locate the tools (ADR 0006). `receivers/esp32` is the firmware for an ESP32
  board that hears the beacons and reports signal strength once a second; `receivers/service` is
  the locating service for the laptop: it fits a position from three or more receivers (1 to
  3 m), smooths it, and writes `toolPositions/{beaconId}` to Firestore. Reports are accepted only
  from receivers named in `rooms.json` with their key. The rules let active users read positions
  and nobody write them. Dashboard map and the phone's arrow to a position come next.
- The app has a working name, **Shelfinder**: on the phone (after GP > Apply Android Settings) and in the
  dashboard. The package name `com.gp.maintenancear` is unchanged.
- Android plugin: listen-only BLE scanner (`BleBeaconScanner`) for every beacon with the project
  UUID. Smooths signal strength and reports far, near, close or immediate (held against it),
  plus "lost" after 5 silent seconds. 33 plugin tests; lint clean.
- Phone app: "Tools near you" on Home; holding the phone against a tool opens its page (with
  the same 2-second guard the chip tap had); while tracking, a close beacon shows "Tool close"
  and a held-against one "You've reached the equipment", even before the marker is seen.
  Bluetooth and location are asked for the first time Home opens after sign-in; saying no
  leaves everything else working. New core tests for `BeaconId`, `BeaconCue`, `NearbyBeacons`.
- Database: `beacons/{beaconId}` links a beacon to its tool, with the same two-way rules the
  chip links had, so one beacon can never open two tools. Each tool's `beaconId` is
  `UUID:major:minor` or empty; the seed gives the 5 dummy tools minors 1 to 5.
- Dashboard: the tool panel shows the beacon.
- Unity: **GP > Apply Android Settings** sets the package name (`com.gp.maintenancear`, which
  the Firebase Android app must use), IL2CPP, ARM64 and OpenGL ES 3, and warns if ARCore isn't
  switched on in XR Plug-in Management.
- Firebase: the app is connected to the real project `shelfie-f62d5` (database in me-central2,
  Dammam). The Unity project now loads the Firebase SDK 13.17.0 (App, Auth, Firestore) from
  `ThirdParty/`, and the Firebase code compiles against it for the first time.
- Unity: **GP > Build Test APK** applies the Android settings, fetches the Android libraries and
  builds `Builds/Shelfinder-test.apk` in one step. First build installed and started on a
  Galaxy S23 Ultra (Android 14).
- Phone app: a rough distance from the beacon signal ("about 2.5 m") on Home and while tracking,
  whenever AR has no distance. Any tool with a beacon can be tracked, including tools someone
  has: those are found by their beacon alone (getting closer, distance, reached), while tools in
  storage keep the AR arrows to their shelf. Beacon-only tracking shows the camera with a big
  signal meter (distance and a bar that fills as you get closer) instead of a black screen.
- Phone app: an AR arrow for tools found by their beacon. The user turns slowly once on the
  spot; their body blocks the signal from behind, so it is strongest facing the beacon.
  `BeaconSweep` fits a wave through the readings of the turn and the arrow points at its peak,
  keeping that direction in the room via AR tracking, and asks for a new turn after 4 m. Tried
  first: working the direction out from distances or from the signal's slope while walking;
  both failed on site because the signal jumps too much. Each reading is saved to
  `beacon-trace.csv` on the phone (development builds) for tuning.
- Phone app: if the signal gets 8 dB weaker than its best while walking along the beacon arrow
  (after 2 m or more), the app says the arrow led the wrong way and asks for a new turn at once.
  The distance on screen is held steady: it only moves when the average signal changes by 2 dB.
- Phone app: two turns from different spots cross to pin the tool's spot (`BeaconFix`). Once
  located, the arrow points at that spot from anywhere with no more turns, and a turn made
  standing still anywhere sharpens it. A turn now gives a direction after three quarters of a
  circle instead of nearly a full one.
- Phone app: direction calibrated from 25 turns made facing the beacon (21 October, two rooms,
  both directions of turning, 10 to 34 s per turn). The signal's peak sits a fixed 42° to the
  right of the beacon whichever way the user turns (the phone is held to the right of the
  body's centre), so that is now taken off; the signal delay is 0.9 s rather than 1 s. What is
  left is about 19° of scatter per turn, from the room, which crossing two turns averages down.
- Phone app: the hold offset is now learned rather than fixed (`HoldOffsetLearner`). Held with
  both hands in front of the chest it was about 8°, not 42°, and a worker can't be told how to
  hold the phone. Each time the user reaches a tool, every turn made on the way is scored
  against where the tool really was and the correction moves a little; it is saved on the phone.
  Also: a jump of over 1 m in the phone's position (AR re-placing its map after losing
  tracking, which happened in six of nine walks on 22 October) now restarts the search, and the
  trace records the AR tracking state.
- Android plugin: the signal is smoothed over time (about 1 s) rather than per reading, with
  single spikes outvoted, so it no longer lags about three seconds behind a once-a-second beacon.
- Docs: ADR 0004 and 0005, beacon setup guide (`docs/setup/ble-beacons.md`).

### Removed
- RFID (NFC) chips: the Kotlin NFC reader, the NFC permission, `TagId`, `ITagReader`,
  `tags/{chipId}`, the `nfcTagId` field and the dashboard's chip line.

### Fixed
- Locating: a Firestore write that hung on a dropped connection let every following second's
  write queue up behind it and land late or out of order, and a write that failed was not
  tried again for up to a minute for a tool that then stood still. One write goes out at a time,
  a position counts as written only once the write went through, and a write that hasn't come
  back after 10 s is given up on and said in the service's log.
- Locating: the laptop's time of day being set back (a network sync, waking from sleep) stopped
  every write until the clock caught up, and kept old readings in the boards' medians meanwhile.
  The service now runs on its own clock (`service-clock.ts`): the time of day at its start plus
  the time run since, which never steps.
- Locating: the map follows a carried tool or person faster. Each board's median now covers 4 s
  (was 6), and the dot switches to its faster follow (half the gap each second, was 0.35) after 2
  seconds away (was 3). In simulation a dot reached within 1 m of a tool moved 3.7 m in about 4 s
  instead of 6; a still dot wanders about as much at 3 dB of noise, 0.3 m instead of 0.2 at 5 dB.
- Phone app: holding the phone next to a receiver board or another phone no longer opens "This
  beacon isn't linked to any tool yet". Boards (major 3) and phones (major 2) send the project
  UUID too, and any of them reading "immediate" was looked up as a tool; now only tool beacons
  (major 1, after the channel sets are folded in) open a tool page or count as tools near you.
- Locating: the service no longer sets each board's `hearsLowDb` from the boards hearing each
  other. That comparison cancels each board's antenna and mounting and can't tell a board that
  sends loud from one that hears low; in the home room it gave r4 -8 dB that the beacon didn't
  bear out. It is only logged now, and `POST /rooms/{id}/hearing` works the offsets out from a
  beacon at known spots instead, and won't save them when the spots are too scattered for them to
  mean anything. Values already in `rooms.json` stay until replaced (the endpoint, or the setup page).
- Receivers firmware: `src/network.h` and `network.cpp` are now `service_link.h` and
  `service_link.cpp`. On Windows (case-insensitive paths) the Arduino WiFi library's
  `#include "Network.h"` picked up our header instead of its own Network library, and the board
  firmware didn't compile.
- Locating: confidence no longer says "Sure" for a dot that rests on one shaded board. With four
  boards the fit has one reading to spare, so a board 10 dB down (a TV, a body) moved the dot
  1.5 m and still read 0.9; the service now refits with each board left out and lowers the
  confidence by how far that moves the dot, never "Sure" with three boards, smoothed over about
  five seconds. Simulated in the presentation room: "Sure" on fixes over 1.2 m off went from
  about 7 in 10 to 3 in 10, on fixes within 0.5 m from 9 in 10 to 2 in 3.
- Locating: reading `GET /positions` advanced the dot's smoothing, so anything polling it sped
  the dot up; it now shows the last second's result.
- Locating: a tool the boards could no longer place could be rewritten with a fresh time for up
  to 30 s and look current; it is now left as last written.
- Receivers: a board no longer stops scanning and reporting while it rejoins the Wi-Fi, and drops
  the readings of a second it couldn't send instead of sending them late. It keeps one connection
  to the service open instead of a new one every second (the service keeps idle connections 30 s),
  and no longer sets `WiFi.setSleep(false)`, which buys nothing with Bluetooth on. It stays with
  a service that answers and moves to another announcer, or back to `SERVICE_URL`, only after three
  failed reports, and after joining waits up to 3 s for an announcement before using `SERVICE_URL`;
  a report that failed on a kept-open connection is retried once on a fresh one; a quiet second still
  posts an empty report so the board's two-minute restart doesn't fire in an empty room. A dry run
  of the service no longer announces itself (`DISCOVERY=1` to test it), so it can't pull the boards
  away from the real service.
- Phone app: the AR arrow showed pink, because the arrow material the scene points at was
  missing from the project; it is restored. "Tool close" no longer stays on screen after walking
  away from a tool tracked by its beacon.
- Phone app: while tracking a tool in storage before the marker is seen, "Tool close" stayed on screen
  after walking away, and the green "You've reached the equipment" could too (missed beacon packets
  while pulling the phone away, or the app pausing). Both now go as soon as the beacon stops saying
  close. Tracking a tool by its beacon alone no longer shows the green "reached" ring floating in
  front of the camera; the green message says it.
- Phone app: the AR camera view stayed black. Switching the AR part off at launch cut AR
  Foundation's "is AR supported?" check short, which left it stuck so every later AR session shut
  itself down. The AR part now starts switched off in the scene, and the app runs the check itself.
- Phone app: the beacon scan could stop after a permission prompt ("No signal from the tool's
  beacon"), and long guidance sentences ran off the screen.
- Phone app: `FirebaseAuthService` did not compile against the real Firebase SDK (its own
  `UserProfile` clashed with Firebase's).
- Android plugin: R8 could strip the beacon classes from a minified Unity build; the keep rule
  now covers them.
- Edge-case pass, 17 October ([audit, second pass](docs/security/audit-2026-10.md#second-pass-17-october-2026)):
  - Phone app: the location prompt now appears on Android 12+ (approximate and precise are asked
    together). Frames without a real signal no longer open a tool page. Bluetooth switched off and
    on from quick settings restarts the scan, and Location off says so instead of "listening".
  - Phone app: the Android Back button works. Errors say what happened (offline, no permission,
    someone else changed it) instead of "That didn't go through". A slow save no longer locks
    Back. The equipment page follows changes made elsewhere and says when a tool was removed. A
    listener stopped by the server shows its error instead of freezing the list. On resume a
    switched-off account goes to Login, and a renamed one keeps working.
  - Phone app: half-written notes no longer follow you to the next tool, Enter can't start a
    second sign-in, a dismissed permission dialog no longer waits forever, hand-edited beacon ids
    ("01", lowercase) match, tools without a name show in the list, and a stale beacon link can't
    open the wrong tool.
  - Dashboard: admins are no longer signed out with "This account isn't set up" when the database
    can't be reached at startup. A stored name with surrounding spaces no longer makes every
    write fail. Saving a phone number offline fails clearly instead of hanging. A banner says when
    the database can't be reached, and failed lookups have "Try again". Long names wrap, Arabic
    text reads the right way round, and Arabic-Indic digits work in phone numbers.

### Security
- Database (needs `firebase deploy --only firestore`): changing a tool's beacon or retiring the
  tool must release the old `beacons/{id}` link in the same write; new tools start with no
  history (`lastLogId: ""`); emails can't contain tabs or line breaks.
- Hosting (needs `firebase deploy --only hosting`): `connect-src` lists only the hosts the
  dashboard calls, `frame-src 'none'`, `Cross-Origin-Resource-Policy`, Bluetooth, serial and HID
  off, and `/` is `no-cache`.
- Seed: `seed/target.ts` refuses to write to a project that already holds data, never mixes
  emulator and cloud, and emulator mode always uses `demo-gp`.
- Phone app: app-data backup is off, and per-sample beacon logging runs in development builds
  only.

### Changed
- Locating: a phone standing still is written every 4 s instead of every 2 (a standing phone's
  fits say little that is new), and `GET /positions` no longer shows a phone's track.
- Existing tool documents need `beaconId` instead of `nfcTagId` before an admin can edit their
  details; re-run the seed (`npm run seed:reset`) to get it.

## [0.2.0] - 2026-10-03

Bug and security audit, October 2026. Every item is listed with its test in
[docs/security/audit-2026-10.md](docs/security/audit-2026-10.md).

In short: the database now refuses every change that would leave a gap in a tool's history,
even from an admin; the dashboard got a cleaner structure, real tests and a dozen bug fixes;
and the app no longer freezes or goes quiet in the cases the audit found. Tags are NFC chips
only from this version on.

### What behaves differently now
- Admins can't edit status, holder or condition directly any more. They issue, return and
  change condition through the same logged steps as everyone else.
- A condition change always needs a note, saved together with the change.
- Only tools in storage can be deleted, and new tools always start in storage.
- Nobody can change their own role or switch their own account off.
- The dashboard signs out when the tab closes and after 30 idle minutes, unless
  "Keep me signed in" is ticked.
- AR tracking is only offered for tools that are in storage and have a place.
- Running the seed twice no longer duplicates data; `npm run seed:reset` starts clean.

### Security
- Rules: admins can no longer change custody or condition without a tracking log, sign changes
  with someone else's id, backdate them, retire a tool someone still has, create tools already
  "issued" or stored at a place that doesn't exist, or switch off / demote their own account.
- Rules: logs copy the tool's place; notes must match the tool's condition, belong to an existing
  tool and hold real text; "condition" logs need a real change; chip links and tools must point at
  each other; places need numeric coordinates; every field has a type and size limit.
- Rules: each update checks only the transition that fits, staying inside Firestore's
  1000-expression budget (new `budget.rules.test.ts`).
- Dashboard: session ends with the tab unless "Keep me signed in" is ticked, and after 30 idle
  minutes; a switched-off or demoted account is signed out or downgraded at once; raw Firebase
  errors are never shown; `el()` refuses event-handler attributes and script URLs; stricter
  ESLint (no `eval`, `document.write`); more hosting headers (`object-src 'none'`,
  `Permissions-Policy`, `X-Frame-Options`, COOP, `noindex`).

### Fixed
- Dashboard: signing in with an employee or switched-off account reset the form silently; a
  profile arriving after sign-out could open the dashboard; any change to any tool rebuilt the
  open panel; a deleted tool stayed open with working buttons; "Retrying..." when nothing
  retried; a production build made with the emulator setting crashed on start.
- Seed: a typo in `issuedTo` seeded the tool as available; re-running duplicated notes and logs;
  notes shared one timestamp (random order); a fake "condition changed" entry for every tool.
- Firebase: `npm test` failed while the dev emulators were running (own ports now).
- App: a dismissed camera prompt froze the Tracking screen; a condition note and its change were
  two separate writes; the equipment list's error message was invisible; AR tracking was offered
  for tools that are out; unknown chips did nothing; double taps opened a page twice; startup
  errors left a blank screen; "with you" counted every free tool when nobody was signed in.
- Docs: the emulator password in getting-started didn't match the seed.

### Added
- Dashboard: search and status/condition filters, loading and empty states, take-back
  confirmation, condition changes and notes with a required explanation (technicians too),
  live notes and users, offline banner, selection kept in the address, phone layout,
  keyboard and screen-reader support for rows.
- App: NFC on/off hint on Home, search by category, serial and holder, clear messages when a
  tool can't be tracked.
- Seed: data validation before writing, fixed ids, `npm run seed:reset`, a switched-off demo
  account, a clear message when the emulators aren't running.
- Tests: 287 rules and seed tests (was 25), 72 dashboard tests (was 3), 74 Unity core tests
  (was 30).

### Changed
- Tags are now RFID (NFC) chips only, one per tool. Bluetooth beacons are removed from the
  app, the Android plugin, the schema (`beaconId`) and the docs. ADR 0002 is rewritten.
- AR tracking: tapping the tracked tool's chip confirms "You've reached the equipment".
- The app asks only for camera access; no location or Bluetooth permission.
- No external RFID reader is planned; the phone's NFC is the only reader.

### Removed
- BLE scanner bridge, RSSI distance estimator and their tests.

## [0.1.0] - 2026-10-02

First scaffold: research done, every part of the system has a home and a passing test suite.

### Added
- Research write-up and three ADRs: Firebase over a local-only DB, NFC + BLE tags, UI Toolkit.
- Docs folder with frontend, backend and database-schema architecture, UI style guide,
  threat model and setup guide.
- Firestore schema, security rules and 25 emulator tests covering issue, return,
  condition notes, roles and tracking logs.
- Seed script with 4 users (admin, technician, two employees) and 5 dummy tools.
- Unity 6 project skeleton with AR Foundation 6.6: login with remember me, home,
  all-equipment tab (issued and available together), equipment page with the latest two
  technician notes, tracking screen with AR arrows (left, right, forward, back, tool close,
  reached) driven by a marker origin plus Bluetooth distance.
- Editor menu `GP > Build Main Scene` that generates the scene.
- In-memory demo backend so the UI runs in the Editor before Firebase is set up.
- 35 C# unit tests for guidance, RSSI distance, tag ids, remember me and permissions,
  runnable with plain .NET in CI.
- Android library (Kotlin) with an NFC reader-mode bridge and a filtered BLE beacon scanner.
- Admin web dashboard (Vite + TypeScript) with the same black and cyan theme.
- GitHub Actions CI, Dependabot, gitleaks secret scanning, PR template.
