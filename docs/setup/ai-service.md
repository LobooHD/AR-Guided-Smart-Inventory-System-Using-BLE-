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

The model only chooses one of three functions; every word of the reply is built by code from the
tool's record and its assigned place, so the model can't invent a place, a holder or a condition.

- `where_is` for a tool, once per tool for up to three tools: one sentence each.
- `which_tool` when the question fits several tools ("the wrench"): the reply asks which one, by name.
- `not_in_inventory` when no tool matches: the reply says so.
- A real tool together with a missing one: the real tool's sentence, then a line saying another is not in the inventory.
- More than three tools: "Ask about up to three tools at a time."
- No function, an unknown function, an unknown id or any other mix: a fixed "ask me where a tool is" reply.

The chat has no memory yet: each question is answered on its own.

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

## The log

One JSON line per event in `logs/ai-service.jsonl`: `start`, `question` (its length, never its
text), `model-choice` (what was chosen, tool ids, milliseconds), `answered`, `model-error`, `question-error`,
`heartbeat-error`, `already-answered`, `model-down`, `model-up`, `stop`. Fields named like keys or passwords are never written.
