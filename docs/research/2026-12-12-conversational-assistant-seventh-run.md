# Conversational assistant, seventh real-model run (2026-12-12)

Run on Salem's PC (reported by the PC session; raw files `GP\ai-bench-results\agentchat-2026-12-12-run7\`
on the PC, not in the repo). Commit 00ef7e7 (the clause-by-clause fact check), emulators, Qwen3.8 27B
Q5_K_M with MTP, agent mode. 63 messages: the 55 of the fifth run plus 8 in Arabic.

## Result

- **Facts:** 0 wrong places, holders, conditions or check times, Arabic included. 0 invented notes
  (one was caught). 0 false "saved"/"forgotten" in sent replies (six drafts were caught and the
  save or forget was then done).
- **Timing:** median 715 ms, p95 2443 ms, max 4219 ms. VRAM 25.9 GB.
- **Not switched live:** 5 replies fell back, 4 of them because of one checker bug.

## What went wrong, and the fix (next commit)

| Message | What happened | Cause | Fix |
|---|---|---|---|
| #19, #27, #33, #54 (drill checks) | Fallback to "kept here: middle of the room", or the latest check dropped | "saw" in "the AI saw nothing wrong" read as a tool called saw that the inventory lacks | "saw" counts as a tool only with a determiner or as "saws" (`VerbToo` in `claims.ts`) |
| #31 (Arabic, gas detector) | Template reply three times | "لم يتم فحصه" (not checked yet) read as "it was checked" | Negation now covers لم, لن, hasn't, haven't; a negated "checked" is no claim |
| #21 (Arabic how-to, language auto) | Answered in English | The language was only checked for a set language, not for auto | With auto, the reply must be in the question's language (Arabic replies may hold Latin names) |
| #40 (recap) | Named the fact the user had asked to forget | Only the prompt asked it not to | A reply that uses a word only the forget request had is sent back; if every draft does, a fixed line says something was left out |
| #26 (unsure check) | "nothing wrong was flagged" for an unsure check | The verdict was in the clause after the one naming the check | A clause right after one about a check is read as about that check; "nothing was flagged" is read as "nothing wrong" |

Also found while writing the tests: "it was checked today" was allowed when the lookup found no
check; it is now refused.

297 service tests pass (16 new in `ai/service/src/run7-2026-12-12.test.ts`). **Not yet rerun with
the real model.**
