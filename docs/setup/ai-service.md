# Running the AI assistant on the PC

The assistant (`ai/service`, ADR 0010) answers chat questions from the database with the model on
this PC. Stage 2 answers one kind of question: where a tool is kept. The answer is the place an
admin assigned to that tool, word for word. The assistant does not track tools and does not read
the receivers' positions (Salem, 2026-12-11); the AR view does the exact finding.

Status: run on the PC on 2026-12-11 with the real model (Qwen3.8 27B) against the Firebase
emulators and the dashboard: 28 questions, replies in about 0.7 s (median), no coordinates and no
unlisted place names in any reply. **Not yet run against the real Firebase project or real receiver
positions.** Results: `docs/research/2026-12-11-ai-service-first-run.md`.

## What it needs

- The model server from `docs/setup/ai-bench.md`, on `127.0.0.1`, with its key in `LLAMA_API_KEY`.
- The assistant's account. The seed creates it with the fixed uid `ai-assistant`
  (`cd firebase && npm run seed`; on a real project set `SEED_AI_PASSWORD` first). The account has
  no profile on purpose, so the rules refuse it everything except what is listed for it.
- Each tool assigned to a place. An admin does that in the dashboard: open the tool, and pick from
  "Kept in". The list offers Salem's nine places (middle of the room, the four walls, the four
  corners) and any other place already in the database. A tool without a place gets "has no place
  set yet".

## Settings (environment variables, never a file in git)

| Variable | Meaning |
|---|---|
| `GP_FIREBASE_PROJECT_ID`, `GP_FIREBASE_API_KEY` | The Firebase project, the same values the dashboard uses |
| `GP_AI_EMAIL`, `GP_AI_PASSWORD` | The assistant's sign-in (`ai-assistant@gp.test` from the seed) |
| `LLAMA_API_KEY` | The model server's key |
| `GP_AI_LLM_URL`, `GP_AI_LLM_MODEL` | Optional. Default `http://127.0.0.1:8080`, `qwen3.8-27b`. Another machine is refused |
| `GP_FIREBASE_EMULATOR_HOST`, `GP_FIRESTORE_EMULATOR_PORT`, `GP_AUTH_EMULATOR_PORT` | Optional, to use the emulators. The Firestore emulator and the model server both default to port 8080, so move one of them |
| `GP_AI_LOG`, `GP_AI_HEARTBEAT_MS` | Optional. Default `logs/ai-service.jsonl`, 30000 |
| `GP_AI_CHAT_MODE` | Optional. `agent` (default): the conversational assistant with memory ([ADR 0011](../adr/0011-conversational-assistant-with-memory.md)). `strict`: the model only picks a tool (ADR 0010) |
| `GP_AI_TIME_ZONE` | Optional. The time zone for the dates it says; this PC's zone by default |
| `GP_FCM_KEY_FILE` | Optional. Path of the Firebase service-account key (`.json`) for phone alerts; must be outside the project folder. Not set: no alerts |

## Trying it on the emulators

The Firebase emulators need Java 21 or newer. If `java -version` shows an older one, use the same
Java `start-firebase.cmd` uses (Android Studio's). The Firestore emulator takes port 8080, so run
the model server on another port (for example `--port 8081`) and set
`GP_AI_LLM_URL=http://127.0.0.1:8081`.

## Run

```
cd ai/service
npm ci
npm start
```

It writes a heartbeat to `aiStatus/assistant` every 30 seconds and around every answer (it checks
the model server's `/health` first and writes `degraded` instead of `ready` when the model is down), answers
questions written to `aiChats/{uid}/messages` (one answer per question, id `reply-<question id>`),
and picks up questions from the last 10 minutes when it starts. Ctrl+C stops it.

## How an answer is made

The default is the conversational assistant ([ADR 0011](../adr/0011-conversational-assistant-with-memory.md)):

- The prompt holds the fixed rules and the tool list first, then the person's settings, what it
  remembers about them, summaries of their last six conversations, and the time. The last 20
  messages of the chat follow, then the question.
- A tool the question names (or the previous message named, for "is it ok?") is looked up by code
  first and handed to the model as a `tool_info` result.
- The model may call `tool_info`, `past_checks`, `remember` and `forget`, up to four rounds, then
  answers in its own words.
- Before the reply is written, code checks it clause by clause (`src/claims.ts`). Each clause's
  subject is the tool it names, else the tool of the clause before, else the tools looked up ("all
  tools" means every one must hold). For that tool it compares the place code and place name, who
  has it, available or issued, good or damaged, the last check's result and time, "it was checked"
  and any technician's note it quotes. A "not on Shelf B" is checked too. A tool word that is not in
  the inventory is refused. Arabic replies are checked the same way (names and places stay in Latin
  letters). A reply that breaks that is fixed by a lookup in code or sent back, up to twice; if it
  still does, only its safe sentences are sent, or the template sentence below for the tools looked
  up. "Saved" or "forgotten" is accepted only after a save or forget that worked.
- Check details (who asked, the note) go only to technicians, admins and the person who asked for
  the check; others hear the tool, the time and the result. The role is read from `users/{uid}`,
  which needs the rule `allow get: if isAi()`.
- A question or check that fails (model or Firestore down) is tried again after 5, 10 s, then the
  person gets an apology reply, or the check is labelled "Not sure". The heartbeat says `degraded`
  while a listener is down and `stopping` is its last write.
- After the first answer that follows a pause of 30 minutes, the conversation before the pause is
  summarised (with up to three facts worth keeping) into `aiMemory/{uid}`, unless the person
  turned memory off.
- While it works it writes what it is doing to `aiChats/{uid}/live/now`, which the dashboard shows.

The strict mode (`GP_AI_CHAT_MODE=strict`) is the ADR 0010 behaviour: the model only chooses one
of three functions; every word of the reply is built by code from the tool's record and its
assigned place.

- `where_is` for a tool, once per tool for up to three tools: one sentence each.
- `which_tool` when the question fits several tools ("the wrench"): the reply asks which one, by name.
- `not_in_inventory` when no tool matches: the reply says so.
- A real tool together with a missing one: the real tool's sentence, then a line saying another is not in the inventory.
- More than three tools: "Ask about up to three tools at a time."
- No function, an unknown function, an unknown id or any other mix: a fixed "ask me where a tool is" reply.

**Before the new chat works on the real project,** deploy the rules and the index:
`firebase deploy --only firestore:rules,firestore:indexes --project <project>` from `firebase/`.

## How a maintenance check is labelled

The service also watches `aiInspections` for checks in state `pending` (including ones left from
before a restart) and takes them in the same queue as questions, one at a time.

1. It reads the check's photo and the tool's reference photo from `aiReferences/{equipmentId}`.
2. It sends both to the model with the instructions measured in the bench's damage test against a
   reference photo (`ai/service/src/inspect.ts`, copied from `ai/bench/src/benches.ts`; change both
   together and measure again).
   If nobody has set one on the dashboard, it uses `references/<tool id>.jpg` in `ai/service`
   (or the folder in `GP_AI_REFERENCES_DIR`), kept on the PC and out of git, so a demo tool can be
   checked straight away. A photo set on the dashboard always wins.
3. The code turns the answer into the label: `good` stays `good`, `damaged` becomes `attention`
   (a technician should look), and everything else becomes `unsure`: the model said unsure, the
   answer was not readable, the model failed, or the tool has no reference photo yet.
4. It writes `verdict`, `aiSaw` (what the model listed, often wrong in detail), `model` and
   `checkedAt`, and sets the state to `checked`. The rules let it do this once, and it never
   changes the tool's condition.

## Phone alerts

When a check is labelled "needs a look" or "not sure", every phone where a technician or admin is
signed in gets an alert: the tool's name and what was seen. Tapping it opens the check, with its
photo, in the phone app. The photo isn't in the alert itself: check photos are stored in Firestore
with no web address an alert could show. Each check alerts once. Phones register themselves in
`pushTokens/{uid}_{device}` when a technician or admin signs in, and remove that on sign-out; the
service removes a phone Firebase says is gone, skips anyone who is no longer a technician or admin,
and sends a phone shared by two accounts one alert.

To turn alerts on, once:

1. Firebase console, the project, the gear icon, **Project settings**, **Service accounts**,
   **Generate new private key**. Save the file outside the project folder, for example
   `C:\Users\<you>\keys\shelfie-push.json`. Anyone with this file can send alerts and more as
   the project, so don't share it, email it or put it in git.
2. Set `GP_FCM_KEY_FILE` to that path where the service's other settings are set (the start
   script), then start the service. The log says `alerts-on`; without the setting, `alerts-off`.
3. The service refuses to start if the file can't be read, isn't a service-account key, is inside
   the project folder, or belongs to another Firebase project.

Each alert writes one `alert` line to the log: how many were sent, skipped (not a technician or
admin), dead (removed) or failed.

## The log

One JSON line per event in `logs/ai-service.jsonl`: `start`, `question` (its length, never its
text), `model-choice` (what was chosen, tool ids, milliseconds), `answered`, `model-error`, `question-error`,
`heartbeat-error`, `already-answered`, `model-down`, `model-up`, `stop`. Fields named like keys or passwords are never written.
