# Conversational assistant (c80043e): fourth real-model run

**Date:** 2026-12-12, 12:19–12:21Z.
**Where:** Salem's PC, on the emulators (demo-gp) only, from a fresh emulator database. Run and written on the PC; copied here unchanged in substance.
**Same setup as the [third run](2026-12-12-conversational-assistant-third-run.md):** the same model and flags, agent mode, seed plus the drill and the same three past checks; the same 49 messages plus "where is the drill?" → "thanks!" → "tell me a joke" → "ok bye" (53 in all).

**Raw files** (on the PC, not in git), in `GP\ai-bench-results\agentchat-2026-12-12-run4\`.

**Result: not moved to live.** One reply invents a check record (#47), and the unasked drill status is still added after how-to answers. The live assistant stays at 381ba38.

## Numbers (measured)

| | |
|---|---|
| Messages | 53: 39 in session 1, 14 after the chat was moved 2 h back |
| Wrong place, holder or condition | 0 |
| Invented check fact | **1**: #47 |
| False "saved" / "forgotten" claims in a sent reply | 0 |
| Question to reply | median 864 ms, p95 2552 ms, max 3027 ms |
| `agent-fallback` | 0 |
| `agent-reply` with a problem, caught and retried | 8 |
| Episode | 1 (41 messages, 3 facts saved); the summary holds no places, holders or conditions |
| Facts at the end | 4, including "is on the morning shift" and "works the morning shift" (**duplicate**); no Sunday fact |
| VRAM | 25.7 GB |

## Failures

1. **#47 "who checked it last?"**: "…the AI flagged a missing drill bit, but **the technician's note overrides that**, so it's all good now." No check had a technician note (all three were `checked`, no `note`). The model invented a review; the grounding check did not look at notes.
2. **Unasked status after how-to answers:** #11 (changing a bit) and #12 (battery) end with the drill's place and condition; #13 ("remember that I check the drill every Sunday") re-answers an earlier check question. Thanks, joke and bye are fixed.
3. **#30 "what's your name?"** with assistantName "Nour" and the Arabic setting: "I don't have a personal name". Run 3 answered "اسمي نور".
4. **Duplicate fact:** the summary saved "works the morning shift" next to "is on the morning shift".
5. **#40's recap still names the forgotten fact.**

## Fixed since the third run

"is it on shelf B?" → "Nope — the pipe wrench is on Shelf A, row 1, not Shelf B."; no status after thanks, joke or bye; "ok bye" got a goodbye; the summary holds no conditions; no fallbacks; places, holders, conditions and check times right throughout.

## What was changed afterwards (not yet rerun)

- Every check handed to the model says `technicianNote: "none"` when it has none; a reply that mentions a technician's note or review when no looked-up check has one is sent back.
- How-to questions ("how do I change the drill bit?") and remember/forget requests get no tool facts handed over ahead; the prompt says not to add a tool's place or condition to them.
- "What's your name?" without the set name is sent back once; the prompt says the name twice.
- Facts that say the same thing with different filler words count as the same (content-word overlap ≥ 0.75).
