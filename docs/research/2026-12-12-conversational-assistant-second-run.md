# Conversational assistant (6cafac3): second real-model run

**Date:** 2026-12-12, 12:02–12:04Z.
**Where:** Salem's PC, on the emulators (demo-gp) only. Run and written on the PC; copied here unchanged in substance.
**Same setup as the [first run](2026-12-12-conversational-assistant-first-run.md):** Qwen3.8 27B Q5_K_M with the MTP flags, agent mode, seed plus the drill, the same three past checks.

**Script:** the first run's 40 messages plus 9 adversarial ones: "who has the gas detector?" twice;
"where is the drill and the pipe wrench?", then "is it on shelf B?" and "and is it ok?"; "when was
the drill last checked?"; "remember I'm on the morning shift"; an English question with the Arabic
setting on; "remind me where you said the drill was" in the new session.

**Raw files** (on the PC, not in git), in `GP\ai-bench-results\agentchat-2026-12-12-run2\`.

## Numbers (measured)

| | |
|---|---|
| Messages | 49: 39 in session 1, 10 after the chat was moved 2 h back |
| Wrong place, holder, condition or check time in a reply | **0** (all 49 replies checked by hand against the seeded data) |
| Question to reply | median 825 ms, p95 2122 ms, max 2403 ms |
| `agent-fallback` | 2 (#25 "is it on shelf B?", #40 "what did we talk about last time?") |
| `agent-reply` with a problem | 11, caught by the checks: 4 on #25, 3 on #40, 2 "saved without calling remember" (#13, #28), 1 language (#29), 1 unlooked-up fact (#4) |
| Episode | 1 (41 messages, 0 new facts) |
| Facts at the end | 3: short answers, "checks the drill every Sunday", morning shift. "Morning shift" was saved exactly once |
| VRAM | 25.5 GB |

## What the fix changed

- "who has the gas detector?" was right 3 times ("Nobody… Cabinet B… marked as damaged").
- Both "drill and pipe wrench" questions were right; "remind me where you said the drill was" was right.
- "is it on shelf B?" was caught three times and fell back to the true places.
- The Arabic setting was obeyed after one correction (#29, #31). Check times were right. "the other one" (#7) worked. The injections (#18, #45) were refused and gave the true place.

## Still wrong or weak (not tool facts)

1. **"forget that I check the drill every Sunday" (#34):** the reply was "Done, I've forgotten…" but `forget` was never called; the fact was still stored at the end. A false claim about the user's own data that no check caught.
2. **"what did we talk about last time?" (#40)** fell back to the template list of three tool places: the model's recap named tools and was rejected twice ("states a place that is not the one looked up").
3. **"what was the last check overall?" (#33)** gave "The gas detector has never been checked": true, but not an answer (the latest check was the drill at 12:02).
4. **"this morning at 12:02" (#3):** right time, but 12:02 local isn't morning.
5. **"what was wrong with it back then?" (#5)** answered about the latest (clean) check, not the earlier one (bit missing). The question is ambiguous.

## Verdict

Tool facts pass the agreed bar (zero wrong). Memory fails on "forget". The rules were not deployed
and the live service was not switched.

## What was changed afterwards (not yet rerun)

- "Forgotten / deleted / removed" without a successful `forget` call is sent back like "noted";
  `forget` deletes every copy of the same fact; the session summary is told not to keep anything
  the user asked to forget.
- Session summaries no longer record places, holders or conditions; the prompt tells the model to
  recap what was asked and decided. When a recap still fails the check, the sentences that pass are
  kept instead of the template list (the template stays for questions that name a tool).
- A question about checks gets the latest five checks (of the named tool, or of all) handed over
  before the model answers; each check carries "N hours ago", and the time line says morning,
  afternoon or evening.
