# Changelog

All notable changes to this project go here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Add your change under **Unreleased** in the same pull request as the code.

## [Unreleased]

**Bluetooth beacons replace the RFID chips.** Each tool carries one DFRobot beacon
broadcasting iBeacon (project UUID, major 1, a minor per tool), set up with "Run in RAM" and
never burned. Holding the phone next to a tool opens its page, Home lists "Tools near you", and
on a tool's page the beacon's signal finishes the last metre.
[ADR 0004](docs/adr/0004-ble-beacons-for-proximity.md), [ADR 0005](docs/adr/0005-beacons-replace-rfid.md)
(supersedes ADR 0002).

### Added
- Phone alerts for checks (Salem, 2026-12-12; he chose real push notifications): when a check is
  labelled "needs a look" or "not sure", the phones of signed-in technicians and admins get an alert
  with the tool and what was seen; tapping it opens the check in the phone app. Sent by the AI
  service through Firebase Cloud Messaging (`ai/service/src/push.ts`, no new package) with a
  service-account key kept outside the repo (`GP_FCM_KEY_FILE`). New `pushTokens` rules with 5 tests
  (422 rules tests), 351 service tests. Setup: [docs/setup/ai-service.md](docs/setup/ai-service.md#phone-alerts).
  Not deployed; no key yet.
- Part orders (Salem, 2026-12-12: "the technician approves part orders"): after a check the
  assistant labels "needs a look", it drafts the parts a fix would need (`ai/service/src/orders.ts`,
  up to 6 parts, generic names, no brands or prices; none when no part is needed) into
  `partOrders/order-<checkId>`. A technician or admin edits the parts and approves or rejects it,
  once; employees never see orders; nothing goes to a supplier and nobody deletes an order. New
  rules with 7 tests (417 rules tests), 335 service tests. Not deployed.
- Part-order card for the dashboard (`dashboard/src/orders/`): the parts with − / + quantity, remove
  and add (whole numbers 1 to 20, at most 6 parts, no duplicate names), an optional note, Approve
  order and Reject. Once decided it is read only and shows who decided; if someone else decided first
  it says so. Also a list of drafts first, then decided orders. 37 new tests (270 dashboard tests).
  On the Checks page: under each check that needs a look, and a Part orders tab with every recent order.
- The assistant knows the app and who it is talking to (Salem, 2026-12-12): the person's name and
  role (from `users/{uid}`), what the dashboard and the phone app can do for that role
  (`ai/service/src/app-guide.ts`; employees are never sent to the dashboard), and what it is (fact
  checked, private memory per person). A new `overview` function lists what needs attention:
  checks waiting for a review, damaged tools and tools never checked for technicians and admins;
  damaged tools and their own tools for employees. It still changes nothing itself (329 service
  tests).
- Assistant page redesigned like a desktop chat app (Salem, 2026-12-12): a list of chats (New chat,
  rename, delete, grouped by day), replies as prose in a serif face with formatting (lists, bold,
  code), Copy and Retry, a reply that types out once it has been checked, a rounded message box
  (Enter sends), a greeting and suggestions for a new chat, and "Your assistant" in a side panel.
  Free fonts (Inter, Source Serif 4, Noto Naskh Arabic, IBM Plex Sans Arabic, OFL) are self-hosted.
  New rules: `aiChats/{uid}/conversations` (owner only), questions and answers carry a
  `conversationId` (the answer must match its question), a person may delete their own messages,
  questions up to 2000 characters and answers up to 4000; one new index (messages by
  `conversationId`, `createdAt`). The PC service reads only the question's own conversation as
  history. 233 dashboard tests, 410 rules tests. Not deployed yet.
- AI assistant reply check rebuilt after a code review, adversarial review and mutation testing
  (Salem, 2026-12-12: "Do we do like mutations? Do we do any kinds of tests that pass QA?"). The
  reply is checked clause by clause and per tool: place, holder, available or issued, condition,
  last check result and time, quoted notes, negations, and Arabic replies
  (`ai/service/src/claims.ts`). "Saved"/"forgotten" count only after it worked. Failed questions
  and checks are retried (3 tries), then an apology or "Not sure". Check details go only to
  technicians, admins and the person who asked (needs the new rule: the AI may `get` `users/{uid}`;
  user messages may not use `reply-*` ids). Dashboard: reference photo saved under the tool chosen
  at Save, unreviewed checks never drop off, chat reads the latest 200, settings save only after
  they load. Mutation-killing tests kept as regression tests (281 service, 185 dashboard, 406
  rules tests). Rules not deployed yet. The real-model run (63 messages, 8 Arabic) had 0 wrong
  facts but found five false refusals or slips, now fixed: "the AI saw nothing wrong" no longer
  reads as a saw, Arabic "not checked yet" is no check claim, with language auto the reply must be
  in the question's language, a recap may not repeat what the user asked to forget, and an unsure
  check can't be called "nothing flagged" (297 service tests;
  [seventh run](docs/research/2026-12-12-conversational-assistant-seventh-run.md)). Eighth run: still
  0 wrong facts; fixed afterwards: a tool's name read as a holder, "no technician has reviewed it",
  recaps (now fall back to the stored summary, never a tool's place), how-to answers sent back
  without a lookup, "remember that I…" needs a remember call, Latin names in Arabic replies, and a
  fact about the previous clause's tool needs that tool looked up (316 service tests;
  [eighth run](docs/research/2026-12-12-conversational-assistant-eighth-run.md)). Ninth run: everything
  above fixed, but "which tools need maintenance?" lost the damaged tool; now "never been checked"
  and "the other tools" are read right, a fallback puts a dropped tool back with a code-written
  condition line, and lists keep their numbering (322 service tests;
  [ninth run](docs/research/2026-12-12-conversational-assistant-ninth-run.md)). Note:
  [2026-12-12-code-review-and-mutation.md](docs/research/2026-12-12-code-review-and-mutation.md).
- AI assistant is now a conversational assistant with memory (Salem, 2026-12-12: "I want the
  features of the frontier models inside of the assistant"),
  [ADR 0011](docs/adr/0011-conversational-assistant-with-memory.md). It answers in its own words,
  looks facts up with functions (`tool_info`, `past_checks`) and every reply is checked in code
  against what it looked up, with the old template sentences as the fallback. It keeps the last 20
  messages, remembers facts about each person (`remember`/`forget`, plus up to three picked when a
  conversation ends) and a summary of each conversation after a 30-minute pause. Each person sets
  what it calls them, its name, style, answer length, language, what it should know, and memory on
  or off, and sees, adds and deletes every memory on the dashboard's Assistant page ("Your
  assistant"). The chat shows what it is doing ("Looking up the Portable Power Drill").
  New rules for `aiProfiles`, `aiMemory` and `aiChats/{uid}/live`, one index on `aiInspections`.
  `GP_AI_CHAT_MODE=strict` keeps the old behaviour. 115 service tests, 168 dashboard tests,
  memory rules tests; emulator run with a stand-in model passed. The first real-model test (40
  messages) gave 5 wrong places or holders from the chat history, so it was not switched on; now a
  named tool (or the tool of a follow-up) is looked up in code before the model answers, place
  codes and "issued to" names must match what was looked up, a reply about a tool it didn't look
  up gets that tool looked up and is asked again, and "noted" without saving, the wrong language
  and duplicate facts are caught. Second run: 0 wrong tool facts in 49 messages, but "forget" was
  claimed without forgetting and a recap fell back to a list of places; now a false "forgotten" is
  sent back, `forget` removes every copy, summaries keep no places or conditions, a failing recap
  keeps its safe sentences, check questions get the latest checks handed over with "N hours ago"
  (128 service tests). Third run clean (0 wrong facts, no false save/forget claims), so it went
  live on the real project on 2026-12-12 (Salem's approval). Polish afterwards: no lookups for
  "thanks"/"bye", "no, it's on Shelf A" allowed for a place the user asked about, a full tool name
  looks up only that tool, summaries keep no places or conditions; then a made-up technician's
  note is sent back, how-to questions and memory requests get no tool facts ahead, the set name is
  enforced, and near-duplicate facts are merged (138 service tests). After the first live message
  (a greeting that pulled in the torque wrench), the old strict-mode help lines are left out of the
  history the model sees (139).
  Notes: docs/research/2026-12-12-conversational-assistant-*-run.md.
- AI assistant: a tool with no reference photo on the dashboard can use one kept on the PC
  (`ai/service/references/<tool id>.jpg`, git-ignored), so the drill check works without setup.
  A dashboard photo always wins (75 service tests).
- AI assistant chat feels like a conversation (Salem, 2026-12-12: "this is not a real convo"): the
  last six messages of the chat go with each question, so "the drill" after "which one do you
  mean?" works; thanks, greetings and "what can you do" get a short reply in the model's own words,
  used only if it names no tool, place or location word (otherwise the old help line); "which one"
  lists up to eight tools; the "Use the AR view" hint is gone while the receivers are off. Tool
  answers still come only from the templates (74 service tests).
- `npm run add-tool:signed-in -- eq-power-drill` (in `firebase/`): adds one tool from the data file
  to a real project by signing in as an admin (email and password typed in the terminal, nothing
  stored), for a PC with no service account. The rules check the write; a tool or place that exists
  is left alone. Tried on the emulators: admin adds, second run changes nothing, technician refused.
- Research note `docs/research/2026-12-12-maintenance-check-first-run.md`: the maintenance check
  with the real model on the emulators labelled all 30 drill photos right (10 good as good, 20
  damaged as needs a look), median 1.8 s per check. Same desk and camera as the reference, so an
  easy test. The assistant's findings no longer read ".;" when joined (72 service tests).
- Research note `docs/research/2026-12-12-drill-detector-v2.md`: with the more varied photos the
  small model (v2s) finds all 92 drills in places it never saw (v1: 72), no false box, about 5 ms
  per photo on the PC; the nano v2 misses 3 and is the phone candidate. Small test, one house.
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
- Assistant, from Salem's first live chats (2026-12-12): "how many tools are available?" looked up
  five of the six tools and said it had no info on the Torque Wrench; a new `inventory` function
  covers every tool (asked for ahead of such questions), a `tool_info` call for more than five tools
  now looks them all up, and a damaged tool nobody has is "not ready to use", not "available".
  "Name the users" got a refusal: a new `people` function lists names, roles and the tools each
  person has out (no emails or ids). Technicians and admins see every account; an employee sees the
  active employees and technicians, like the users rules. The rules now let the assistant account
  list `users` (needs a rules deploy). The assistant no longer says an admin set its name: staff
  set it under Assistant > Your assistant on the dashboard; an employee is told the phone app has
  no rename setting yet. Each person in the people list now says what they can use (phone app and
  dashboard, phone app only, or nothing when turned off): the model had put admins and technicians
  under "phone app only (employees)" (live chat 21:20Z) (real-model run on 2efeb60: 39 replies, all correct, 1 harmless fallback); the fallback came from "1 is out on loan" after a list being read as about the last tool, now fixed).
- Dashboard hosting deploy (found while going live, 2026-12-12): `firebase deploy --only hosting`
  from `firebase/` failed with "../dashboard/dist is outside of project directory". Hosting now
  serves `firebase/hosting-dist/` (git-ignored), and `npm run deploy:hosting -- --project <id>` in
  `firebase/` copies `dashboard/dist` there first (`scripts/copy-dashboard.mjs`, refuses when no
  build exists). Headers are unchanged; checked on the hosting emulator (200, full CSP).
- Real-model run 12: more right replies kept (controls like "the Damaged switch", Gulf "ما خربان",
  "four tools have never been checked", tab names, "needs your review" for an unsure check, a how-to's
  "in its place"); "what needs my attention?" falls back to the tools that need someone; questions
  about parts get the waiting part orders; no duplicate facts under the person's own name.
  [Notes](docs/research/2026-12-12-conversational-assistant-twelfth-run.md)
- Real-model run 11: nine right replies were refused by the fact check and replaced (actions like
  "mark it damaged", Gulf Arabic "ما تم فحصه", list headings, "Employee One" vs "Employee Two",
  the person who ran a check, "what can you do?"); a fallback never drops that a tool is damaged or
  cuts a how-to step. The assistant knows the current dashboard pages, part orders and alerts, and
  lists part orders waiting in its overview. A missing part now gets a replacement in the draft
  order. [Notes](docs/research/2026-12-12-conversational-assistant-eleventh-run.md)
- An Arabic question whose draft answer is sent back by the fact check is asked again for an
  Arabic answer (real-model run 10, #21: an Arabic how-to got an English reply).
- CI: the Android plugin job could not start (`gradlew` was not marked executable), and the
  dashboard job failed its dependency audit (`cross-spawn` and `minimatch`, development tools
  only). `gradlew` is executable now and the dashboard's lock file is updated; no dashboard code
  changed.
- Receivers service: lock file updated so its dependency audit passes (`cross-spawn`, a
  development tool); no service code changed.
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
