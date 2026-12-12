# Code review, adversarial review and mutation testing of the AI work (2026-12-12)

Salem asked (12 December): "Did you run like verifiers, validators, and testers … agents that
argue, different agent models? … Do we do like mutations? Do we do any kinds of tests that pass
QA?" This note records what was run on the AI service (`ai/service`), the Firestore rules, the
dashboard's AI pages and the phone's live camera, what was found and what was fixed.

## Who reviewed what

| Reviewer | Scope | Result |
|---|---|---|
| Opus review agent | `ai/service` (agent, service, store, main) | 2 critical, 13 major, 9 minor findings; 26 tests that proved bugs |
| Sonnet review agent | Firestore rules, dashboard AI pages | Minor findings only |
| Sonnet review agent | Unity live camera (before the phone test) | Findings fixed in commit 43c3877 on `claude/maintenance-check-on-ar-finder` |
| Sonnet mutation agent | Stryker on agent.ts, service.ts, answer.ts, assistant-model.ts | Scores below; new tests that kill survivors |
| Team on Salem's PC | Whole AI work at c6c6b8d, finders and refuters arguing | 18 confirmed, 9 refuted (raw: `GP\ai-bench-results\qa-2026-12-12\review-findings.md` on the PC) |

Fable was used only for the latency and phone battery work, as Salem asked.

## Main findings (proved by a failing test)

- **C1:** a wrong condition or check result was never compared with the record. "The Portable
  Power Drill is damaged" passed for a good drill, and "in good condition" for a damaged one.
- **C2:** Arabic replies skipped every fact check.
- A fact said about one tool could be matched against another tool in the same reply; a negated
  claim ("not on Shelf B") was not understood; a "saved" claim passed after a failed save.
- Check details (who asked, technician's note) were given to any signed-in person.
- A failed question or check was never retried and the heartbeat could say "ready" while busy or
  after "stopping".
- Dashboard: the reference photo could be saved under a tool chosen after pressing Save, a check
  needing a technician could drop out of the list, and memory settings could be saved before they
  loaded (wiping them).

## What changed

- `ai/service/src/claims.ts` (new): the reply is checked clause by clause and per tool: place code,
  place name, holder, available or issued, condition, last check result and time, "it was checked"
  and quoted notes. Negations, questions and "if" clauses are handled; Arabic is checked too.
- Memory claims count only saves and forgets that worked.
- Retries (3 tries with backoff), then an apology or a "Not sure" label; honest heartbeat.
- Check details only for technicians, admins and the person who asked. The rule
  `allow get: if isAi()` on `users/{uid}` lets the service read the role. **Not deployed yet**
  (needs Salem's yes), so on the real project everyone gets the short view for now.
- Rules: user messages may not use `reply-*` ids (they could pose as the assistant).
- Dashboard fixes in commit 7477f40.

## Mutation testing (Stryker, run by the mutation agent, not added to the repo)

Score = killed or timed-out mutants / all mutants.

| File | Mutants | Before | After the new tests |
|---|---|---|---|
| ai/service/src/agent.ts | 1374 | 56.4% | 71.4% |
| ai/service/src/service.ts | 172 | 58.1% | 68.6% |
| ai/service/src/answer.ts | 310 | 72.3% | 80.0% |
| dashboard assistant-model.ts | 338 | 76.6% | 94.4% |

The "after" scores were measured on the code before the clause-by-clause checker; they were not
measured again after it (**UNVERIFIED** on the current code). The new tests are kept as
regression tests: `ai/service/src/*.mutation.test.ts` and
`dashboard/src/assistant/assistant-model.mutation.test.ts`. Tests the agent wrote as
"known gap" (`it.fails`) now pass as normal tests against the new checker; a few expectations were
changed on purpose: a plain true denial ("No, it's not on Shelf B.") is allowed, and "Noted." with
memory off is caught.

Totals at the time of writing: ai/service 281 tests, dashboard 185, rules 406, Unity core 462 (on branch `claude/maintenance-check-on-ar-finder`).

## Not done yet

- Re-run the 55-message real-model test (plus Arabic) on the new checker.
- Deploy the rules change and switch the live service (Salem's yes needed).
- Per-user limits on questions and checks; the badge and list queries download photos (needs a
  data change); tests for `llm.ts` and the dashboard pages; Stryker in the repo and CI.
