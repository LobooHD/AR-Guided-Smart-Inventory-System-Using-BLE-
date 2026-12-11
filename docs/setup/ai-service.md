# Running the AI assistant on the PC

The assistant (`ai/service`, ADR 0010) answers chat questions from the database with the model on
this PC. Stage 2 answers one kind of question: roughly where a tool is, as one of the room's fixed
place names. It never gives coordinates; the AR view does the exact finding.

Status: run on the PC on 2026-12-11 with the real model (Qwen3.8 27B) against the Firebase
emulators and the dashboard: 28 questions, replies in about 0.7 s (median), no coordinates and no
unlisted place names in any reply. **Not yet run against the real Firebase project or real receiver
positions.** Results: `docs/research/2026-12-11-ai-service-first-run.md`.

## What it needs

- The model server from `docs/setup/ai-bench.md`, on `127.0.0.1`, with its key in `LLAMA_API_KEY`.
- The assistant's account. The seed creates it with the fixed uid `ai-assistant`
  (`cd firebase && npm run seed`; on a real project set `SEED_AI_PASSWORD` first). The account has
  no profile on purpose, so the rules refuse it everything except what is listed for it.
- Nothing for the place names. The assistant builds Salem's nine names (2026-12-11) from each room's
  plan in `rooms/{id}`, which the locating service writes: "middle of the room" at the centre of the
  room's box, "in the corner by receiver N" at receivers 1 to 4, and "on the wall between receiver A
  and receiver B" halfway between the two. It answers with the name whose point is nearest to the
  tool. To use other names or points, set `GP_AI_PLACES` to a file like `places.example.json`.

## Settings (environment variables, never a file in git)

| Variable | Meaning |
|---|---|
| `GP_FIREBASE_PROJECT_ID`, `GP_FIREBASE_API_KEY` | The Firebase project, the same values the dashboard uses |
| `GP_AI_EMAIL`, `GP_AI_PASSWORD` | The assistant's sign-in (`ai-assistant@gp.test` from the seed) |
| `LLAMA_API_KEY` | The model server's key |
| `GP_AI_LLM_URL`, `GP_AI_LLM_MODEL` | Optional. Default `http://127.0.0.1:8080`, `qwen3.8-27b`. Another machine is refused |
| `GP_FIREBASE_EMULATOR_HOST`, `GP_FIRESTORE_EMULATOR_PORT`, `GP_AUTH_EMULATOR_PORT` | Optional, to use the emulators. The Firestore emulator and the model server both default to port 8080, so move one of them |
| `GP_AI_PLACES` | Optional. A places file that replaces the names built from the room plans |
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
tool's record and its measured position, so the model can't invent a place, a holder or a condition.

- `where_is` for a tool, once per tool for up to three tools: one sentence each.
- `which_tool` when the question fits several tools ("the wrench"): the reply asks which one, by name.
- `not_in_inventory` when no tool matches: the reply says so.
- A real tool together with a missing one: the real tool's sentence, then a line saying another is not in the inventory.
- More than three tools: "Ask about up to three tools at a time."
- No function, an unknown function, an unknown id or any other mix: a fixed "ask me where a tool is" reply.

The chat has no memory yet: each question is answered on its own.

## The log

One JSON line per event in `logs/ai-service.jsonl`: `start`, `question` (its length, never its
text), `model-choice` (what was chosen, tool ids, milliseconds), `answered`, `model-error`, `question-error`,
`heartbeat-error`, `already-answered`, `model-down`, `model-up`, `stop`. Fields named like keys or passwords are never written.
