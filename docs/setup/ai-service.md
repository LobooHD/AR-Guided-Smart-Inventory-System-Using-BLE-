# Running the AI assistant on the PC

The assistant (`ai/service`, ADR 0010) answers chat questions from the database with the model on
this PC. Stage 2 answers one kind of question: roughly where a tool is, as one of the room's fixed
place names. It never gives coordinates; the AR view does the exact finding.

Status: the loop, the rules and the sign-in were run end to end against the Firebase emulators with
a stand-in model on 2026-12-11. **Not yet run with the real model or the real project.**

## What it needs

- The model server from `docs/setup/ai-bench.md`, on `127.0.0.1`, with its key in `LLAMA_API_KEY`.
- The assistant's account. The seed creates it with the fixed uid `ai-assistant`
  (`cd firebase && npm run seed`; on a real project set `SEED_AI_PASSWORD` first). The account has
  no profile on purpose, so the rules refuse it everything except what is listed for it.
- `ai/service/places.json`: copy `places.example.json` and put in the room's place names with a
  point (x, z in metres, the same frame as the room's receivers) for each. The assistant answers
  with the name whose point is nearest to the tool.

## Settings (environment variables, never a file in git)

| Variable | Meaning |
|---|---|
| `GP_FIREBASE_PROJECT_ID`, `GP_FIREBASE_API_KEY` | The Firebase project, the same values the dashboard uses |
| `GP_AI_EMAIL`, `GP_AI_PASSWORD` | The assistant's sign-in (`ai-assistant@gp.test` from the seed) |
| `LLAMA_API_KEY` | The model server's key |
| `GP_AI_LLM_URL`, `GP_AI_LLM_MODEL` | Optional. Default `http://127.0.0.1:8080`, `qwen3.8-27b`. Another machine is refused |
| `GP_FIREBASE_EMULATOR_HOST`, `GP_FIRESTORE_EMULATOR_PORT`, `GP_AUTH_EMULATOR_PORT` | Optional, to use the emulators. The Firestore emulator and the model server both default to port 8080, so move one of them |
| `GP_AI_PLACES`, `GP_AI_LOG`, `GP_AI_HEARTBEAT_MS` | Optional. Default `places.json`, `logs/ai-service.jsonl`, 30000 |

## Run

```
cd ai/service
npm ci
npm start
```

It writes a heartbeat to `aiStatus/assistant` every 30 seconds and around every answer, answers
questions written to `aiChats/{uid}/messages` (one answer per question, id `reply-<question id>`),
and picks up questions from the last 10 minutes when it starts. Ctrl+C stops it.

## How an answer is made

The model only picks which tool the question is about. The sentence is built by code from the
tool's record and its measured position, so the model can't invent a place, a holder or a
condition. If the model names no tool, the person gets a fixed "ask me where a tool is" reply.

## The log

One JSON line per event in `logs/ai-service.jsonl`: `start`, `question` (its length, never its
text), `model-choice` (tool id, milliseconds), `answered`, `model-error`, `question-error`,
`heartbeat-error`, `stop`. Fields named like keys or passwords are never written.
