# Conversational assistant: twelfth real-model run (2026-12-12)

Run on the PC, emulators, commit 86513ec, the run-11 questions. Results on the PC:
`ai-bench-results\agentchat-2026-12-12-run12\`.

| | Run 11 | Run 12 |
|---|---|---|
| Median / p95 / max | 872 / 3941 / 5933 ms | 1039 / 4801 / 6382 ms |
| Fallbacks | 9 | 10 (3 through the new final lookup) |
| Wrong place or holder shown | 0 | 0 |
| Part order for the missing bit | none | "Drill bit" ×1, "If the original can't be found" |

Better: "how do I approve a part order?" is answered with Checks → Part orders → Approve order;
the employee is told part orders are a technician's job; separate conversations stay separate.

## Still refused right drafts, and what changed

| # | Draft said | Read as | Fix |
|---|---|---|---|
| 19 | "use Add a note with the **Damaged** switch" | the drill is damaged | Markdown is stripped first; "the Damaged switch/toggle/box" is a control |
| 21 | "ضع البطارية الجديدة في مكانها" (put the new battery in its place) | a place claim | In a how-to, مكانه/مكانها without a place code places nothing |
| 28 | "the check 26 hours ago flagged the bit" | only the latest check was in hand | A lookup keeps the latest three checks (the model is still shown the newest) |
| 40, 65 | "a few tools / four tools have never been checked" | the tool talked about before was never checked | Tools in general ("three tools", "tools that…") are compared with nothing |
| 58 | "ما خربان" (not broken), then a stray `</think>` and the same line again | broken | "ما" before a word negates it; text before a stray `</think>` is dropped |
| 65 | "came back not sure… needs your review"; "(Needs review / Part orders tabs)" | a "needs a look" verdict; a verdict for the last tool named | "Needs a look/review" fits an unsure check; tab and button names are no claims; "needs attention" about a damaged tool with no check is about its condition |
| 66, 73 | "Flag what needs attention: damaged tools…" | a condition with nothing looked up | Part of saying what the assistant can do |

Other changes:
- When no draft holds for "what needs my attention?", the reply lists the tools that need someone
  (damaged, or a last check that needs a look or wasn't sure), not where every tool is kept.
- A question about parts or orders, from a technician or admin, gets the overview with the waiting
  part orders first (#68 said no order existed when one did).
- An employee's overview says reviews and part orders aren't theirs to see, so it doesn't say "none" (#75).
- A fact saved twice under different names for the same person ("The Field Technician is on the
  morning shift" and "The user is…") counts as the same fact.
