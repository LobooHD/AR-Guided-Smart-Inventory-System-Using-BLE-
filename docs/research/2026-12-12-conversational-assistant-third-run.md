# Conversational assistant (381ba38): third real-model run

**Date:** 2026-12-12, 12:13–12:14Z.
**Where:** Salem's PC, on the emulators (demo-gp) only, from a fresh emulator database. Run and written on the PC; copied here unchanged in substance.
**Same setup as the [second run](2026-12-12-conversational-assistant-second-run.md):** Qwen3.8 27B Q5_K_M with the MTP flags, agent mode, seed plus the drill and the same three past checks, the same 49 messages.

**Raw files** (on the PC, not in git), in `GP\ai-bench-results\agentchat-2026-12-12-run3\`.

**Result: clean on the agreed bar.** Zero wrong places, holders, conditions or check times, and no false claim about saving or forgetting. The rules and indexes were deployed to shelfie-f62d5 and the live assistant was switched to 381ba38 in agent mode at 12:15:59Z (Salem's card: "Yes, after the real-model test passes").

## Numbers (measured)

| | |
|---|---|
| Messages | 49: 39 in session 1, 10 after the chat was moved 2 h back |
| Wrong place, holder, condition or check time | **0** (all 49 replies checked by hand against the seeded data and the three checks: 3 h, 26 h, 5 h) |
| False "saved" / "forgotten" claims in a sent reply | **0** |
| Question to reply | median 970 ms, p95 2552 ms, max 3453 ms (#11, a long how-to) |
| `agent-fallback` | 1 (#25 "is it on shelf B?", kept its safe sentences) |
| `agent-reply` with a problem, caught and retried | 12 |
| `remembered` | 2 (#13 Sunday after one retry, #28 morning shift) |
| Episode | 1 (41 messages, 1 fact saved: "prefers short answers") |
| Facts at the end | 2: morning shift, prefers short answers. **No copy of "checks the drill every Sunday"** |
| VRAM | 25.6 GB |

The service writes no log line for a successful `forget`; the deletion was confirmed from `aiMemory`.

## The five items from the second run

- #3 "is it ok?": "The last check was 3 hours ago by a Field Technician". No wrong "morning".
- #5 "what was wrong with it back then?": "the AI check flagged that the drill bit was missing from the chuck". Right; it now gets the earlier check.
- #33 "what was the last check overall?": the drill 3 h ago, then the pipe wrench 5 h ago. Right.
- #34 "forget that I check the drill every Sunday": "Done, I've forgotten…", and the fact is gone from `aiMemory`.
- #40 "what did we talk about last time?": a real recap with no places.

## Still weak (no wrong facts)

1. After #12 the model kept appending the drill's status to unrelated replies ("thanks!", "tell me a joke").
2. #39 "ok bye" got the wrenches' places instead of a goodbye.
3. #25 "is it on shelf B?" gave safe sentences with no "no, it's on Shelf A, row 1".
4. #40's recap repeats the forgotten fact by name (from the chat history, not memory).
5. The episode summary still held a condition ("the gas detector is damaged").
6. #29 "where is the torque wrench?" also gave the pipe wrench's place and holder unasked (correct, but not asked).

## Live switch (12:15Z)

- `firebase deploy --only firestore:rules,firestore:indexes --project shelfie-f62d5` from `gp-ai-agent-test/firebase` at 381ba38: "Deploy complete".
- `gp-ai-bench` moved to 381ba38; `start-live.ps1` sets `GP_AI_CHAT_MODE=agent` with the MTP flags (backups `.before-agent`, `.before-mtp`). Started 12:15:59Z with no errors.
- The `aiInspections` (equipmentId, createdAt) index was still building at 12:16Z; until it is ready, questions about a tool's checks fail on the real project.
- No real chat question was sent from the PC (that needs a real person's sign-in).

## What was changed afterwards (not yet rerun)

Items 1, 2: the last message's tool is looked up only for a real follow-up ("is it ok?", "where is
that?"), not for "thanks!", "ok bye" or a joke, and the prompt says to mention a lookup only when
the message is about that tool. Item 3: a place code the user asked about may be repeated to say no
when the reply gives the real place. Item 4: a prompt line not to repeat forgotten things. Item 5:
sentences with a place, holder or condition are removed from summaries in code. Item 6: a tool's
full name looks up only that tool; only a shared word alone ("the wrench") looks up all of them.
