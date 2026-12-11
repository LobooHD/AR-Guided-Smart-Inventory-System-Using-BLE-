# AI and automation brainstorm, 2026-12-06

Status: **brainstorm only. Nothing here is built and nothing is finally decided** unless the line
says "Salem". Source: the "AI implementation" thread, 2026-12-06 (Salem and Claude).

## Why

- The head of department told Salem that a lot of the system's functions are manual and need to
  be automated, and that the project needs AI object detection (Salem, 2026-12-06). His exact
  list of flaws is not written down.

## Salem's idea

- A fixed camera looks at the equipment. Object detection plus an LLM marks each tool's
  condition (good, damaged, needs repair) instead of the technician doing it by hand.
- A chatbot messages the technician with the decision, the reasons and the image. The technician
  clears a false flag.
- If a part is missing or the tool is badly damaged, the LLM recommends ordering the part.
  **The technician approves the order, not the admin** (Salem, 2026-12-06).
- In sync with the dashboard and the mobile app. Salem is thinking of RAG, accurate tool calling
  and memory.
- Tests will use the dummy tools (Salem, 2026-12-06).
- Deadline: Salem said not to plan around one (2026-12-06).

## What the code has today (checked on `c598246`)

- Condition is `good` or `damaged` only (`firebase/firestore.rules`, `conditions()`).
- A tool can only be issued when its condition is `good` (`isIssueToSelf`).
- A condition change needs a technician, a tracking log and a condition note in the same write
  (`isConditionChange`, `conditionNotes` rules). Technician changing damaged back to good is
  already an allowed path.
- No Cloud Functions folder, no Storage section in `firebase/firebase.json`, no photo field, no
  parts or orders collections.
- The locating service is the existing example of a trusted backend writer (`toolPositions`,
  `rooms`: no client may write them).
- Each tool stores `lastUserUid`.
- UNVERIFIED: whether the app has push notifications (not checked).
- UNVERIFIED: how reliably the current code can tell which phone took a tool (not read yet).

## Claude's points, agreed by Salem unless noted

- Object detection finds and names objects; it does not judge damage without labelled photos of
  our own damaged tools. A vision-language model can judge condition with reasons without
  training. Proposed pipeline: identify the tool, crop it, vision model returns a structured
  verdict with reasons. Salem agreed detection needs training and will train on the dummy tools.
- A fixed overlooking camera is weak (one side, tools hide each other, BLE positions 1 to 2 m off
  cannot match a beacon to pixels). Salem agreed it is weak. Proposed instead: an inspection spot
  under the camera at return (not answered by Salem yet).
- A trained detector on the 5 dummy tools can tell them apart by looks; it fails when two tools
  look the same. Estimate, not measured: 100 to 200 varied photos per tool. Staged damage gives a
  demo accuracy number, not an oilfield one.
- The technician clearing false flags covers a wrong "damaged" only. A wrong "good" contacts
  nobody and the tool gets issued. Proposed: keep the manual "mark damaged" flow; the AI asks the
  technician when unsure and never clears a tool to good by itself (not answered yet).
- A flagged tool cannot be issued until someone answers. Open: who is messaged, and what happens
  if nobody answers.
- "Needs repair" is a third condition: rules, app and dashboard all change.
- The AI must be a backend service that writes the log and the note itself, signed as the AI.
- The image needs Firebase Storage, cropped to the tool; the message holds a link.
- The chatbot message as a card: photo, reasons, "Confirm damaged" / "It's fine", optional
  question box (proposed).
- RAG needs something to retrieve: inspection criteria per tool and a parts list. Without a parts
  list the model invents part names. Memory: the tool's Firestore history plus a reference photo
  of each tool in good condition. Tool calling: few narrow tools (read tool, read history,
  propose condition, create order request, notify) with fixed output fields.

## Proposed package (answers "too manual"; not yet confirmed by Salem line by line)

| Manual step today | Automation | Needs AI |
|---|---|---|
| Technician issues a tool to self | Boards stop hearing the tool; the phone held against it says who; a backend service writes the issue and log | No |
| Technician returns a tool | Boards hear it in storage again; the service writes the return | No |
| Technician marks condition, writes a note | Camera at return, vision model proposes with reasons, technician confirms or clears | Yes |
| Nobody is told about overdue or missing tools | Scheduled check on logs and silent beacons sends a message | No |
| Ordering a part | Model drafts an order request from a parts list; the technician approves (Salem); shown read-only on the dashboard (proposed) | Partly |

- Trigger for automatic issue and return should be "no board hears it" / "heard in storage
  again", not an exact position (positions are 1 to 2 m off).
- Also proposed: a shelf camera checking each tool is in its slot; checking at return that the
  tool is the one on record; a small test set of good and damaged photos with measured accuracy.

## Open questions

- Where does the parts list come from?
- Which phone is credited when a tool leaves the room?
- Who gets the flag message, and what happens when nobody answers?
- Inspection spot at return, or the always-on fixed camera?
- Which vision model, and does it run in the cloud or locally?

## Real-time detection on the phone (added later the same day)

- Salem wants object detection running live on the phone, and it will be built (Salem,
  2026-12-06). Phone: Samsung S23 Ultra. **Target: 30 FPS is fine** (Salem, 2026-12-06).
- Checked on `c598246`: the Unity app has AR Foundation and ARCore 6.6.2
  (`unity/GPMaintenanceAR/Packages/manifest.json`), no model-running package, no streaming
  package, and no code reading camera frames.
- Proposed by Claude, not yet confirmed: run the detector on the phone, not over a live stream to
  a PC; draw every frame and detect in the background; pin each detection to a 3D point through
  ARCore so labels stay locked on; the damage verdict comes from one still photo sent to the
  vision model, not from live video.
- Proposed order: (1) speed test of a ready-made small detector on the S23 Ultra with AR and
  Bluetooth running, (2) train on the 5 dummy tools, (3) pinned labels, (4) link a detection to
  the tool's record and cross-check with its beacon, (5) damage check.
- UNVERIFIED: detections per second on the S23 Ultra (estimate 30 or more with a nano-size
  model; the speed test confirms it). UNVERIFIED: whether Unity's inference package works as
  needed on Unity 6.3.

## Local LLM on Salem's PC (added later the same day)

- Salem wants the LLM to run on his own PC and be as capable as possible: RTX 5090 (32 GB of
  video memory), 64 GB RAM, a Ryzen 9 X3D processor (exact model not confirmed) (Salem,
  2026-12-06).
- Proposed by Claude, not yet confirmed: one vision model with tool calling served locally, with
  output forced to a fixed schema; an agent service next to it holding the few inventory tools
  and the Firebase admin access; the phone and dashboard talk to Firestore only.
- Shortlist from web pages read on 2026-12-06, none tested by us: Qwen3.8 27B (about 18 GB),
  Gemma 4 31B (about 20 to 22 GB), Qwen3-VL 32B (about 21 GB), all at 4-bit. Sources:
  promptquorum.com local vision models page (updated 2026-11-06), llmrun.dev tool-use list for
  32 GB, d-central.tech agent-capability article (2026-07-18). UNVERIFIED until run on the PC
  against our own tool photos.
- **Salem approved the local-LLM plan** (2026-12-06). The PC will not be brought to the final
  presentation; the AI part is shown as a recording made at home (Salem, 2026-12-06).
- Proposed, not answered: the app and dashboard must keep working when the PC is off, showing the
  AI features as unavailable, in case a grader tries the system live.

## Camera Salem owns (added later the same day)

- Logitech BCC950 Conference Cam, 1080p up to 30 fps, UVC H.264, autofocus, part numbers
  960-000867 / 960-001005 (Salem, 2026-12-06, from the product listing).
- Proposed by Claude: use it as the fixed camera, plugged into the PC by USB, at an inspection
  spot close to the tool; lock focus and exposure. UNVERIFIED (from Claude's memory, not checked
  on the device): motorised pan and tilt, about 78 degree view, controllable from the PC.

## Shelf camera the LLM can turn (added later the same day)

- Salem's idea (2026-12-06): the BCC950 is placed at the equipment shelf, and the LLM turns the
  camera and inspects each tool, so the manual condition check is no longer needed.
- Claude's points (proposed, not answered by Salem):
  - Good: nobody carries the tool to an inspection spot, so the check is fully automatic. "Turn
    the camera" and "take a photo" become tools the LLM calls.
  - It can: sweep the shelf on a schedule or when the boards hear a tool return; check each tool
    is present and matches its reference photo; flag visible problems on the side facing the
    camera, with the photo and reasons sent to the technician.
  - It cannot: see the underside or the inside of a tool.
  - Placement: above or opposite the shelf looking down, about 50 to 80 cm away, all 5 tools
    within about one metre. On the same shelf the near tools hide the far ones.
  - Give each tool a marked place so it always lies the same way; put a lamp over the shelf.
  - Wording for the head of department: it automates the routine visual check and the
    technician handles what it flags. Do not claim it replaces manual checks.
- UNVERIFIED (Claude's memory, to check when the camera is plugged in): the zoom is digital, so
  it adds no detail; whether the camera can be sent to an exact angle and report where it
  points. If it cannot, let the detector steer (turn until the tool is centred), at a second or
  two per move (estimate).
- First check when the camera is connected: what its motors and zoom can do from the PC.

## Decisions of 2026-12-11 (Salem)

- **Chatbot location answers are approximate.** "Where is the torque wrench" is answered with
  one of a fixed set of location names that Salem will supply (for example "between receiver 4
  and receiver 3", "the middle of the room"), never an exact position. It must not interfere
  with the tracking or the AR; the technician then finds the tool with the AR. It helps the
  technician, it does not replace him (Salem, 2026-12-11). The list of names is not supplied yet.
- **Object detection finds the tool and does not rename it** (Salem, 2026-12-11). Read by Claude
  as: the detector locates the tool, and the name shown always comes from the inventory record.
- **The AI clears a tool as good when it sees nothing wrong** (Salem, 2026-12-11; this replaces
  Claude's earlier proposal that the AI never clears to good). **It must not mark a tool damaged
  just because it could not reach a verdict; an unsure case goes to the technician to confirm the
  condition.** Salem will send several sample photos of each tool, clearly good and damaged.
- **Workflow:** the plan is worked out and agreed between Claude and a second Fable 5.2, with
  regression, mutation, black box and performance tests, and loggers that show the system works
  as intended (Salem, 2026-12-11). Plan: Claude Doc "AI implementation plan" (https://claude.ai/artifact/E57FA7achTz1nenpvB77dQ), drafted and reviewed 2026-12-11, not yet approved by Salem.
- Open tasks are to be handled carefully (Salem, 2026-12-11).

## Three-reviewer argument on the plan, 2026-12-11

- Asked by Salem (2026-12-11): three reviewers with different temperaments (Opus 5.5 as skeptic,
  Fable 5.2 as pragmatist, Sonnet as examiner, all at high effort) read the plan, gave a verdict
  alone, then answered each other. All three: approve with changes. The plan (Claude Doc "AI
  implementation plan", section "Three-reviewer argument") was revised by Claude accordingly;
  **not yet approved by Salem**.
- Checked in `firebase/firestore.rules` by the reviewers: any technician may change damaged to
  good (`isConditionChange`), any active account may issue a tool to itself (`isIssueToSelf`),
  and `validUser` allows only a fixed field list, so the AI's limits need new rules and its
  identity cannot be a profile field.
- Main changes: a damage smoke test and a phone speed test in the bench stage; one detector
  trained before the condition check and exported for PC and phone; the two looks differ on
  purpose; a sealed set of at least 30 different damages with a pass mark that can fail (at most
  1 cleared as good); 90 % mutation score on the verdict rules and role filter, 75 % elsewhere;
  the blind spot check runs in measurement runs only; the model picks the second look from a
  short list while code walks every slot; a fixed account id for the AI; dashboard chat before
  phone chat; a "Confirm return?" card instead of automatic issue and return.
