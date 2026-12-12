# First live chats with the assistant (2026-12-12)

Salem chatted with the live assistant (6207697 on shelfie-f62d5) at about 19:40Z and sent a
screenshot. Causes are from the live service log (function calls, looked-up ids, rejections; the log
holds no message text) and the code.

| Question | What happened | Cause | Fix |
|---|---|---|---|
| "i want you to name the users mr shelfinder" | "I can't list the individual user accounts…", and "the workshop admin set [the name Shelfinder]" | No function could read people (the rules let the assistant `get` one profile, never list). No function was called; the name claim was made up by the model. | `people` function; rules `allow get, list: if isAi()` on `users`; prompt says each person sets the name under Your assistant. |
| "how many toold are available?" | 4 of 6 "available", "I don't have info on the Torque Wrench 1/2in Drive in this lookup"; the damaged gas detector counted as available | First draft rejected (place/holder without a lookup); the retry's `tool_info` returned 5 tools (`Limits.toolsPerLookup` = 5; the schema's `maxItems` is 5 too). Status said "available, nobody has it" for a damaged tool. | `inventory` function over every tool, called ahead of count/availability/list questions; `tool_info` looks up more than 5 in batches; a damaged tool nobody has is "not ready to use". |

Also in the log (not a bug): at 19:51Z a drill check came back "needs a look" (bit missing, tape on
the handle), a part order was drafted and the alert went to 1 phone.

Tests: `ai/service/src/live-2026-12-12.test.ts`. UNVERIFIED with the real model until the next run.

## Real-model run on 2efeb60 (PC, emulators)

13 questions × admin, technician, employee in fresh chats (39 replies): median 965 ms, p95 2979 ms.
Every count right (4 ready, pipe wrench out, gas detector not ready), people per role right
(employees never see admins), no invented people, no "admin set my name". One fallback: a
technician's "list all the tools" draft was refused three times for "says Torque Wrench … is issued"
although the drafts were right. Cause: the closing "1 is out on loan" was read as about the tool named last (the torque wrench). Fixed: a clause that opens with a count ("1 is…", "so 4 are…") is about no one tool.
The employee was told to rename the assistant "in the app", but the phone app has no such setting
(checked: only `assistantName` is read in `FirestoreAssistantRepository.cs`); the prompt now says so.
Minor: Arabic "المشرفون لا يظهران" (dual verb for a plural).

## Live chat 21:20Z (0590f66)

"Name all the users that have access to dashboard, users that can access the application": staff were
listed under "Dashboard", employees under "Phone app only", then "4 active accounts can use the app";
it corrected itself when asked. Cause: `people` gave roles but not access, so the model guessed from
the roles. Fix 19d2471: a `canUse` line per person and an `access` line in the `people` result.
