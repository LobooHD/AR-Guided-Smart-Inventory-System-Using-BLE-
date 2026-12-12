# Conversational assistant, eighth real-model run (2026-12-12)

Run on Salem's PC (reported by the PC session; raw files `GP\ai-bench-results\agentchat-2026-12-12-run8\`
on the PC). Commit 7e9330d, emulators, same 63 messages as the seventh run.

## Result

- **Facts:** 0 wrong places, holders, conditions or check times, 0 invented notes, 0 false
  save/forget claims; Arabic facts right.
- **Timing:** median 825 ms, p95 2067 ms, max 4612 ms. VRAM 25.8 GB.
- Fixed since run 7: "mark the drill as damaged", "when was the drill last checked?", the Arabic
  gas detector question, the unsure check.
- **Not switched live:** four replies still useless, one odd.

## Still wrong, and the fix (next commit)

| Message | Reply | Cause | Fix |
|---|---|---|---|
| #33 last check overall | Template place line | "The … Gas Detector has never been checked" read as a person "Gas Detector" who has a tool | Names made only of tool-name words are no holder |
| #54 who reviewed the drill's last check | Kept sentences | "saw" after a determiner still read as a tool; "no technician has reviewed it" read as a review claim | "saw" followed by what was seen is a verb; a negated review or note is no claim |
| #40 what did we talk about last time | Template place line | Recap stated tool facts, the check looked them up, the fallback was the tool template; a past "I saved that" was read as this turn's claim | Recaps are sent back without lookups, "saved/forgot" in a recap is about earlier turns, the fallback is the stored summary of the last conversation (or "no summary yet"), never a tool template |
| #21 Arabic how-to | The drill's place | The draft named a place, the check looked the tool up, the model then answered with it | How-to questions and recaps are sent back with "answer without tool facts" instead of a lookup |
| #36 remember I prefer short answers | "I'm Nour." | No remember call, nothing false said | "Remember that I/my…" with memory on needs a remember call, else sent back; if it never comes, "I couldn't save that" |
| #56 Arabic | Sent back 3 times for language | Long Latin names counted against Arabic | Tool names, places, people and conditions are left out of the language count |

Found while writing the tests: a clause that names no tool could state a fact about the tool of
the clause before without that tool being looked up ("the Gas Detector, which is in Cabinet B");
that tool is now looked up first.

316 service tests (19 new in `ai/service/src/run8-2026-12-12.test.ts`). **Not yet rerun with the
real model.**
