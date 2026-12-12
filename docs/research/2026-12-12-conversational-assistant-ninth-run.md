# Conversational assistant, ninth real-model run (2026-12-12)

Run on Salem's PC (raw files `GP\ai-bench-results\agentchat-2026-12-12-run9\`, with 89 captured model
drafts). Commit b1ae669, emulators, same 63 messages.

## Result

- 0 wrong places, holders, conditions or check times; 0 invented notes; 0 false save/forget.
- Median 810 ms, p95 2481 ms, max 5426 ms; VRAM 25.9 GB; 2 fallbacks.
- Every run-8 item fixed (#33 latest check, #54 not reviewed, #40 real recap, #21 Arabic how-to,
  #36 saved on the turn).
- **Not switched live because of #32**, "which tools need maintenance?": all three drafts were right
  (the gas detector is damaged and never checked), but the check refused them and the fallback
  kept only a sentence about the pipe wrench, so the damaged tool was dropped.

## Causes and fixes (next commit)

- "has never been checked, so a technician should look at it" was read as a check result
  ("needs a look") with no check behind it. "Never / not yet / hasn't been checked", "no checks"
  and Arabic "لم يُفحص" are now a claim of their own: true when the lookup has no check, refused
  when it has one; the clause after it is not read as a check result.
- "The other tools are all in good condition" was compared with the tool of the sentence before.
  "The other / the rest" now means every other tool, and all of them must hold.
- A fallback that drops every sentence about a tool the draft talked about now adds, for a
  maintenance or check question, one code-written sentence with that tool's condition and last
  check ("The Portable H2S Gas Detector is marked damaged and has never been checked.").
- "maintenance", "service", "condition" questions now get the latest checks handed over first.
- #21: a list that lost a step kept the bare number; kept sentences now stay on their lines and a
  numbered list is renumbered.

322 service tests (`ai/service/src/run9-2026-12-12.test.ts` new). **Not yet rerun with the real model.**
