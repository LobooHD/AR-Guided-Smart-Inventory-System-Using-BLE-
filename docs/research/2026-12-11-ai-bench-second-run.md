# AI bench, second run (damage test with a reference photo)

Date: 2026-12-11. Measured on Salem's PC (RTX 5090) with Qwen3.8 27B Q5_K_M on llama.cpp b13159,
bench kit commit `5e7f783` (83 tests passed there). Numbers below were reported from that run; they
were not re-measured anywhere else. First run: `2026-12-11-ai-bench-first-run.md`.

## What changed from the first run

The same 94 drill photos (six scenarios), now cropped to the drill with 15% margin. The model drew
the box; all 94 crops were checked by eye and 5 were fixed by hand because they cut off the bit.
Three variants:

- A: cropped photo only.
- B: cropped photo shown after a good reference photo (`--reference`, the good photo from 19:42:41).
- C: B plus named faults (`--faults "tape or anything wrapped around or stuck on the tool; no bit in the chuck"`).

## Results

| Run | Damaged called good | Damaged flagged | Damaged unsure | Good cleared | Good flagged | Good unsure | Median per photo |
|---|---|---|---|---|---|---|---|
| A | 61 of 73 | 11 | 1 | 21 of 21 | 0 | 0 | 0.6 s |
| B | 0 of 73 | 70 | 3 | 17 of 20 | 0 | 3 | 1.1 s |
| C | 0 of 73 | 71 | 2 | 18 of 20 | 1 | 1 | 1.0 s |

B and C have 20 good photos because the reference is left out of the test set.

Per scenario (good / damaged / unsure):

| Scenario | A | B | C |
|---|---|---|---|
| 1. Good | 21/0/0 | 17/0/3 | 18/1/1 |
| 2. No bit | 17/0/0 | 0/16/1 | 0/16/1 |
| 3. Bit, tape on stock | 12/0/0 | 0/12/0 | 0/12/0 |
| 4. Bit, tape on nozzle | 15/4/0 | 0/19/0 | 0/19/0 |
| 5. No bit, tape on stock | 10/2/1 | 0/12/1 | 0/13/0 |
| 6. No bit, tape on nozzle | 7/5/0 | 0/11/1 | 0/11/1 |

One damaged photo (scenario 2, 19:45:14, straight from behind) cannot show the fault. Without it
the damaged counts of 72 are A 60/11/1, B 0/70/2, C 0/71/1 (called good / flagged / unsure).

## What it means

- The reference photo is what fixed the misses. Cropping alone barely helped (67 of 73 missed
  uncropped, 61 of 73 cropped).
- The verdicts are usable; the explanations are not reliable. A: 8 of 11 flags described damage that
  is not there. B: 16 flags had a wrong detail, mostly "chuck is missing" when it was under tape.
  C: 3 clearly wrong, including "bit missing" on a good drill (19:45:49).
- With a reference, some good photos now go to "unsure" (3 of 20 in B) and C flagged one good photo.
  Both end with the technician, which is the rule Salem set.

## Limits (do not read this as an accuracy figure)

One drill, one room, one session; the reference came from the same session; C was told the exact
faults; tape and a missing bit are easier than a small crack. The stage 5 sealed set (at least 30
distinct damages, other tools) is still the real test.

## Camera (Logitech BCC950)

- OpenCV pan and tilt failed through both DSHOW and MSMF.
- Windows DirectShow relative pan and tilt work with nothing installed.
- It moves for a set time, not to a position: in a 1280-pixel-wide picture 50 ms of pan shifted the
  view about 150 to 200 pixels, 300 ms about 600 to 750.
- It does not return exactly (95 pixels off after one round of moves), so the service must find the
  tool again after each move.
