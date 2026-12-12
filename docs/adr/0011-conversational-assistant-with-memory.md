# ADR-0011: A conversational assistant with memory, checked against the inventory

**Status:** Accepted, 12 December 2026 (code and emulator test done; real-model test on the PC pending)
**Builds on:** [ADR-0010](0010-local-ai-on-the-pc.md), which it changes for the chat only

## Context

ADR 0010 let the model only pick a tool; code wrote every word of a chat answer. That kept facts
right but, after the first real use, Salem wrote (12 December 2026): "The assistant does not feel
like a natural, smart, intelligent AI. It seems like a generic chatbot. It needs to have a
conversation with the technician with its own history, and it remembers and it can carry
conversations, different sessions, a good memory... A very high long term, short term memory,
customization, etc. ... I want the features of the frontier models inside of the assistant."

His fixed rules still stand: the assistant names the place assigned to a tool and never tracks it
(11 December), it helps the technician and does not replace him, and an AI check is a first look
a technician confirms.

## Decision

**The model talks in its own words and looks facts up with functions. Code checks every reply
against what the functions returned in that same turn before it is sent.**

- **Functions (read-only, plus memory):** `tool_info` (place, issued to whom, condition, latest
  check), `past_checks`, `remember`, `forget`. Up to four rounds of calls, then it must answer.
  It still can't issue, return, order or edit anything.
- **Lookups in code first:** a question that names a tool, or follows a message that did ("is it
  ok?"), gets that tool looked up by code before the model answers, and the result is handed to
  it as a `tool_info` result. A shared word ("the wrench") looks up every tool it could mean.
- **Grounding check (`checkReply`, `ai/service/src/agent.ts`):** a reply may say where a tool is,
  who has it, its condition or its checks only for tools looked up in this turn, and only with
  the places and people those lookups returned. Place codes ("Shelf B", "row 2") must appear in
  a looked-up place; "issued to <name>" must match a looked-up holder. When the reply talks about
  a tool it didn't look up, code looks it up and asks again without the bad draft; otherwise it
  is sent back with a correction. After two tries the reply is the template sentence from ADR 0010
  for the tools looked up (or "I couldn't check that"). The same check sends back "noted" without
  a `remember` call and a reply in the wrong language (those are sent anyway after two tries).
- **Short-term memory:** the last 20 messages of the chat go with each question.
- **Long-term memory, per person:** facts (`aiMemory/{uid}/facts`), saved when the person asks or
  tells something lasting, or picked by the model when a conversation ends; and a summary of each
  conversation (`aiMemory/{uid}/episodes`), written after a pause of 30 minutes. The latest six
  summaries and up to 50 facts go into the prompt. Nothing that looks like a password or code is
  kept (checked in code on both sides).
- **Customisation (`aiProfiles/{uid}`):** what to call the person, the assistant's name, style,
  answer length, language (auto, English, Arabic), what it should know about them, and memory on
  or off. Memory off is enforced by the rules too.
- **Privacy:** only the person and the assistant read any of it; admins don't. The person sees,
  adds and deletes every fact and summary on the dashboard's Assistant page.
- **"What it's doing":** the assistant writes one `aiChats/{uid}/live/now` line ("Looking up the
  Portable Power Drill") that the chat shows while the person waits.
- **Fallback:** `GP_AI_CHAT_MODE=strict` brings back the ADR 0010 behaviour unchanged.

## Consequences

- Answers read like a person and use what it knows about the technician; tool facts are still
  only what the database says, now checked in code instead of written by code.
- First real-model test (19c2e9b, 12 December, emulators, 40 messages): 5 replies had a wrong
  place or holder, all answered from the chat history without a lookup ("Shelf B, row 2", "issued
  to Employee One"); the first check only looked for "kept/located/stored" wording. The code-side
  lookups and the stricter check above were added for that. The check still can't catch an
  invented place written with none of the words or codes it looks for; **UNVERIFIED** how often
  the model does that after the change.
- A tool question now takes two model calls (lookup, then answer) instead of one, and the answer
  is longer text. **UNVERIFIED** latency on the 5090; to be measured with the tuning results.
  The fixed part of the prompt comes first so llama-server can reuse its cache.
- New rules and one index (`aiInspections` by `equipmentId`, `createdAt`) must be deployed to the
  real project before the new chat works there.
- Code review and mutation testing (12 December, branch `claude/project-thread-wpuvzc`): the reviewer
  proved that a wrong condition or check result was never compared ("the drill is damaged" passed
  for a good drill) and that Arabic replies skipped every fact check. The check now works clause by clause and
  per tool (`ai/service/src/claims.ts`); see
  [the review note](../research/2026-12-12-code-review-and-mutation.md). The AI service also needs
  `get` on `users/{uid}` to read the asker's role; until that rule is deployed, everyone gets the
  short view of check details.
