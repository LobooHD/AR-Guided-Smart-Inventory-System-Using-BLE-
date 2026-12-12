# Maintenance check, first run with the real model (2026-12-12)

Run on Salem's PC by the PC session, commit `d48d09b`, **emulators only** (nothing written to the real
Firebase project). Model: Qwen3.8 27B on llama-server, 127.0.0.1. Results, service log and dashboard
screenshot are on the PC in `GP\ai-bench-results\mcheck-run` (not in git).

## Setup

- 31 scratch copies from the first drill batch (`GP\pics`), 1600×900 JPEG, at most 190 KB each.
- Reference photo: one good photo, side view with the bit in (`19:42:41`).
- Test photos: 10 other good ones and 20 damaged (4 each from s2 to s6).
- The technician set `aiReferences/eq-power-drill` with instructions; Employee One sent 30 checks;
  `ai/service` labelled them.

## Results

| Photos | Looks good | Needs a look | Not sure |
|---|---|---|---|
| Good (10) | 10 | 0 | 0 |
| s2 no bit (4) | 0 | 4 | 0 |
| s3 bit, tape on stock (4) | 0 | 4 | 0 |
| s4 bit, tape on nozzle (4) | 0 | 4 | 0 |
| s5 no bit, tape on stock (4) | 0 | 4 | 0 |
| s6 no bit, tape on nozzle (4) | 0 | 4 | 0 |

No damaged photo was labelled good. Time per check (service log): median 1.78 s, range 1.39 to 2.11 s,
slower than the bench's about 1 s because these are whole 1600×900 photos. GPU: about 25.4 of 32.6 GB in use
(the model), 60 to 97% busy while checking.

Example texts: "White tape is wrapped around the lower part of the handle"; "The drill bit is missing
from the chuck; A white band or tape is wrapped around the handle". (The run showed ".;" between
findings; fixed after the run by dropping each finding's closing full stop.)

The dashboard's `#/checks` page showed "Needs review (20)" with photo, label, what the assistant saw,
instructions and note box, with no console errors.

## Limits

- **Easy test:** the reference and all test photos come from the same session, desk and camera. Phone
  photos in other places, with a phone reference photo, are the real test.
- Emulators only; the phone screen has not been built or tried yet.

## First phone checks on the real project (same day, 13:49 to 13:51 Riyadh time)

Phone app a885776 on Salem's S23, assistant at 8e4d158 with the drill's reference photo kept on the
PC (a phone photo, drill flat, bit in). Labels read back from the database by the PC session:

| Photo | Label | What the assistant saw |
|---|---|---|
| Drill flat on a wooden table, no bit, dim light | Needs a look | "The drill bit is missing from the chuck" |
| Drill in hand, bit in, no tape | Looks good | (nothing) |
| Drill in hand, bit in, green tape near the front | Needs a look | "A piece of green tape is wrapped around the black chuck of the drill" (the tape was on the collar behind the chuck) |

About 2 s each. Three photos only, but with backgrounds, hand-holding and light unlike the reference.
