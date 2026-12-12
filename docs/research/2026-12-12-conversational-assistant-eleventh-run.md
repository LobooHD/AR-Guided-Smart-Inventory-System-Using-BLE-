# Conversational assistant: eleventh real-model run (2026-12-12)

Run on the PC (Qwen3.8 27B Q5_K_M, llama.cpp CUDA with MTP), emulators, commit 9ca2152: the run-10
questions plus 12 new ones (awareness, part orders, separate conversations, employee limits) and 3
drill checks. Alerts off (no key set). Results file on the PC:
`ai-bench-results\agentchat-2026-12-12-run11\`.

| | Run 10 (a8db7b9) | Run 11 (9ca2152) |
|---|---|---|
| Median / p95 / max | 871 / 3117 / 4785 ms | 872 / 3941 / 5933 ms |
| Fallbacks | 1 | 9 |
| Wrong place or holder shown | 0 | 0 |
| Language matched | all | all |

Separate conversations held: conversation B didn't know the job number said in conversation A.
The checks were labelled right (2 good, 1 needs a look). No part order was drafted for the missing
drill bit: the order prompt treated a missing accessory as "probably elsewhere".

## Why 9 fallbacks: the check refused right drafts

| # | Question | Refused because | Fix |
|---|---|---|---|
| 19 | mark the drill as damaged | "use the option to mark it damaged" read as "the drill is damaged" | Buttons and actions ("mark it damaged", Report damage, Mark repaired) are no condition claim |
| 21 | كيف أغير البطارية؟ | a how-to step naming the drill counted as an unlooked fact; the fallback cut that step | The same draft is checked again after a code lookup, instead of cutting steps |
| 31 | is the gas detector ok? (Arabic) | "وما تم فحصه" (never checked) read as checked; the fallback then gave only the place | Gulf "ما تم فحصه" is a negation; a fallback for a damaged tool says it is damaged |
| 32 | which tools need maintenance? | "**Never checked:** Field Toolbox…" applied to the tool of the item before | A short heading before ":" stays with the list after it |
| 47, 55 | who checked it last? | "by Employee One" matched the holder "Employee Two" by first name | A first name doesn't count when another full name starts with it; the person who ran a check is no holder claim |
| 65 | what needs my attention today? | "Employee One ran a check … on the drill" read as a holder claim | As 47 |
| 66, 72 | what can you do? | "I can tell you where a tool is kept, who has it" read as a place claim | Saying what the assistant can do, with nothing looked up and no place or person named, is no claim |

The fallback that added lost tools now puts them after the reply, not above its first line.

## Gaps in what it knew

- "How do I approve a part order?" guessed Settings: the app guide had no Part orders. It now
  lists the dashboard pages by their current names (Tools, People, Map, Checks with Needs review /
  All checks / Part orders, Assistant, Settings), the phone's Assistant tab and alerts, and that the
  assistant drafts part orders but changes nothing itself.
- An employee asking about part orders was pointed at the dashboard. Employees are now told a
  technician handles parts, and how to report damage on the phone.
- "What parts did you suggest?": the overview now lists part orders waiting for a decision
  (technicians and admins only).
- "Done by you" was matched by name; the check's requester is now "you" only when the account matches.

Not re-run yet: the twelfth run checks these fixes with the real model.
