# ADR-0010: A local AI on the PC, where the model describes and code decides

**Status:** Proposed, 11 December 2026 (on trial until the stage 1 bench test passes)
**Builds on:** [ADR-0001](0001-firebase-firestore-over-local-db.md), [ADR-0006](0006-fixed-receivers-locate-tools.md)
**Numbering:** 0008 and 0009 are taken by the AR pin and "a zone, not a spot" decisions, which
are not in this branch yet.

## Context

The head of department told Salem that too many of the system's functions are manual and that
the project needs AI object detection (Salem, 6 December 2026). Checking a tool's condition,
answering "where is it" and drafting a part order are all done by hand today. Salem decided
(6 and 11 December) that the AI runs on his own PC (an RTX 5090 with 32 GB of video memory),
that the model is Qwen3.8 27B, that object detection runs live on the phone, that a Logitech
BCC950 camera at the shelf is turned by the model to inspect tools, that the AI clears a tool
as good when it sees nothing wrong and sends anything unsure to a technician, and that the
chatbot names a place in the room and never an exact position.

A language model is the wrong thing to trust with a decision. It has no reliable sense of how
sure it is, the chosen model is reported to loop on tool calls with thinking on, and nobody has
published a test of it seeing damage (`docs/research/2026-12-06-qwen38-27b-vs-qwen3vl-32b.md`).
A wrong "good" lets a damaged tool be issued, because issuing requires condition `good`
(`firebase/firestore.rules`, `isIssueToSelf`).

## Decision

**The model only describes what it sees and picks from closed lists. Plain, tested code outside
the model makes every decision and every write.**

- **Where it runs.** Three processes on the PC: llama.cpp's server with the model, reachable
  only on 127.0.0.1 with a key; an AI service in Node and TypeScript (`ai/service`, same
  conventions as `receivers/service`) that owns the tools, prompts, rules, queue, logs and every
  AI write; and a Python vision worker that drives the camera and runs the shelf detector, with
  no database access and no keys. The laptop's locating service is unchanged; the two machines
  meet only in Firestore.
- **Who it is.** The AI signs in as its own account with one fixed id that the seed creates and
  the rules name. New rules for that id: it may change a tool only from good to damaged and only
  while the tool is in storage, it may never issue or return, nobody may change its role, and it
  is the only writer of the AI collections. It cannot write `toolPositions` or `rooms`, like
  every other client. No service-account key is kept on the PC.
- **Condition verdicts.** Two photos that differ on purpose, each judged alone. Both good with
  no findings: cleared, recorded in the inspection only. Both reporting the same damage: flagged
  damaged, unconfirmed, and a technician confirms or clears. Anything else, including any error:
  sent to a technician with the condition unchanged. The AI never turns damaged back to good.
- **Location answers.** Code turns the last position into one of Salem's place names, each tied
  to receivers, and writes the sentence from a template. Coordinates never reach the model.
- **Names.** Every tool name shown comes from the inventory record.
- **Order of work.** A bench test on the PC first (`ai/bench`), with a written go or no-go,
  before anything is built on the model. The full plan and its checks are in the Claude Doc
  "AI implementation plan".

## Consequences

- Every decision can be replayed from its log and tested without the model: the rules are pure
  functions with unit, property and mutation tests.
- The model can be swapped (Qwen3-VL 32B is the proposed fallback, not yet approved by Salem)
  without touching the rules.
- The AI features need the PC switched on. The app and dashboard must work as today without it
  and show the AI as unavailable.
- Fully automatic issue and return is not part of this decision: giving custody to the nearest
  phone would write wrong custody records. A "Confirm return?" card the holder taps is.
- Not yet in code: everything above except the bench test kit in `ai/bench`.
- Unverified until the bench test runs on the PC: that the model takes two photos in one
  request, that its tool calls behave with thinking off, that it can see damage on the dummy
  tools through this camera, and what the camera's motors can do from Windows.
