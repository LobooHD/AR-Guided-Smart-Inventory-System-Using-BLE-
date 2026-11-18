# Home room beacon walk, 2026-10-28

Salem's room at home (room id `workshop`), 3.89 m (x) x 6.43 m (z) by tape. Boards after the
co-developer remounted them high: r1 (0.70, 0) y 2.27, r2 (3.20, 0) y 2.23, r3 (3.89, 5.93)
y 2.31, r4 (0, 6.01) y 2.39. r1/r2 x are estimates; r3/r4 z come from Salem's board-to-board
tape (r2-r3 about 5.97 m, r1-r4 about 6.05 m).

**Correction, 2026-11-18:** the r1/r2 x values above (0.70 and 3.20) and the S1/S1b/S2/S2b
spots built on them were estimates. The live `rooms.json` on the laptop has r1 at (0.30, 0)
and r2 at (3.34, 0), from Salem's tape later the same evening (read on the laptop on
2026-11-18 by the session working there; not checked from here). The rows below are left as
they were measured and written; the -58 dBm / 3.5 model was fitted with the old positions.

**Mirrored, found 2026-11-18:** the map these positions are in runs x the wrong way. Facing the
r1/r2 wall from inside the room, r1 is on the left (Salem, 2026-10-28, with a photo; the
measuring walk of 2026-11-18 agrees), and the map puts it on the right. The service cannot
see this: every distance is the same either way. The phone's camera can, and could not line
the room up. Every x on this page reads right as 3.89 - x. See
[the walk alignment note](2026-11-17-ar-walk-alignment.md), "Fourth room test".

One beacon (`9DD3C467-8A71-4F61-9CCE-B5F011ACA86C`, major 1, minor 1), 30 s per spot, about 29
`/readings` samples per board, medians in dBm ("-" = board not heard). Fixes from the
service's own `locate()`. Times are UTC.

Board heights (y): r1 2.27, r2 2.23, r3 2.31, r4 about 2.39 m (Salem). The room plan was the
presentation room's (3.7 x 7.35) until 16:50; the r3/r4 z values above were set at 17:05, and
S3/S4 positions are relative to them.

| Run | UTC | Where (x, z) | Beacon height | Resting / held | Valid | r1 | r2 | r3 | r4 |
|---|---|---|---|---|---|---|---|---|---|
| P1 | 16:36 | "0.5 m from r1" on the presentation plan; Salem was actually between r1 and r2 | about 0.75 m | held | no: wrong room plan | -70 | -81 | -70 | -81 |
| S1 | 16:54 | 1 m in front of r1 (0.70, 1.0) | about 0.75 m | held | no: r3 off; superseded by S1b | -54 | -76 | - | -79 |
| S2 | 16:56 | 1 m in front of r2 (3.20, 1.0) | about 0.75 m | held | no: r3 off; superseded by S2b | -70.5 | -62 | - | -77 |
| S3 | 16:59 | 1 m in front of r3 (2.89, 5.93) | about 0.75 m | held | yes | -80 | -78 | -71 | -81 |
| S4 | 17:05 | 1 m in front of r4 (1.0, 6.01) | about 0.75 m | held | yes | -69 | -69 | -67 | -59 |
| S5 | 17:10 | centre (1.9, 3.15); x is 1.79 to 1.82 m from one long wall, side not given | 0.50 m | resting | yes | -72 | -70 | -72 | -61 |
| S1b | 17:14 | 1 m in front of r1 (0.70, 1.0) | 0.73 m | resting | yes | -60 | -78 | -75 | -75 |
| S2b | 17:17 | 1 m in front of r2 (3.20, 1.0) | 0.46 m | resting | yes | -85 | -65 | -76 | -79 |
| S3b | 17:20 | 1 m in front of r3 (2.89, 6.13), about 0.3 m from the far wall, wooden door to its right | 0.46 m | resting | yes; supersedes S3 | -65 | -68 | -61 | -71 |
| S4b | 17:23 | 1 m in front of r4 (1.0, 6.01) | 0.46 m | resting | yes; supersedes S4 | -68 | -71 | -66 | -66 |

| S4c | 17:28 | as S4b, after peeling (maybe double-layer) tape off r4's module | 0.46 m | resting | yes | -70 | -71 | -66 | -66 |

| S4d | 17:49 | as S4b (about 1 m out from r4's wall, about 0.5 m from the far wall), workshop door next to r4 **closed** | 0.43 m, clear acrylic table | resting | yes | -67 | -71 | -70 | -60 |

S4b vs S4c: r4 -66 both times, so the tape on r4 made no difference. S4b vs S4d: closing the
workshop door next to r4 raised r4 from -66 to -60 (+6 dB), dropped r3 from -66 to -70, and cut
the live fix error from about 3.2 m to 1.96 m (fix (1.43, 4.09)). The open door panel shadowed
r4. A taped power strip sits on the slatted wall about 0.5 m from r4 (photo, 2026-10-28).

S3b's table being 0.3 m from the far wall suggests r3 is at z about 6.1, not 5.93; refitting with
r3 at 6.1 changed nothing that matters (mean 1.49 vs 1.51 m).

## Final fit: resting spots only (S1b, S2b, S3b, S4b, S5), live hearsLowDb

| Model | Mean error | S1b | S2b | S3b | S4b | S5 |
|---|---|---|---|---|---|---|
| Old: -46 dBm, exponent 3.6 | 1.81 m | 0.49 | 0.73 | 3.64 | 4.02 | 0.19 |
| **New: -58 dBm, exponent 3.5 (applied)** | **1.51 m** | 0.07 | 0.73 | 3.35 | 3.18 | 0.23 |
| -69, 1.8 with hearsLowDb all 0 | 1.47 m | 0.20 | 0.51 | 2.97 | 2.16 | 1.51 |

Applied via PUT /rooms/workshop on 2026-10-28 17:25 UTC: it improves the mean, doesn't make the
front or centre worse, the exponent isn't at a grid edge, and -58 matches the resting 1 m
readings (r1 -60, r2 -65, r3 -61, r4 -66). The far end stays 3 m off: there all four boards
read within 5 dB of each other (S4b: -66, -66, -68, -71), so signal strength can't tell the
two far corners from the middle. UNVERIFIED cause: reflections along the 6.4 m room (multipath).

## First fit, before S3b/S4b (held S3/S4), kept for the record

The fit below used S1b, S2b, S3, S4, S5, each with its own beacon height.

## Fix error, old model vs best refit (mean over the 5 spots)

| Model | hearsLowDb | Mean error | S1b | S2b | S3 | S4 | S5 |
|---|---|---|---|---|---|---|---|
| Old: -46 dBm, exponent 3.6 | live (r1 2, r2 3, r3 1, r4 -8) | 1.52 m | 0.49 | 0.73 | 3.14 | 3.04 | 0.19 |
| Best grid fit: -47, 1.5 | live | 1.41 m | 1.02 | 1.21 | 1.02 | 3.20 | 0.58 |
| Old: -46, 3.6 | all 0 | 1.76 m | 1.02 | 1.37 | 2.44 | 1.88 | 2.10 |
| Best grid fit: -69, 1.8 | all 0 | 1.12 m | 0.20 | 0.51 | 1.92 | 1.43 | 1.51 |

## What it shows

- With the held S3/S4 the refit barely helped and its exponent sat on the grid edge (1.5), so it
  was not applied; the resting S3b/S4b gave the -58 / 3.5 fit above, which was applied.
- r4's `hearsLowDb` -8 (from the boards hearing each other) is contradicted by the beacon: 1 m
  from r4 it read -59, quieter than r1's -54 held the same way. Board-to-board reciprocity can't
  tell a board that hears loud from one that *transmits* loud. UNVERIFIED cause; it would be
  confirmed by swapping r4's position with another board, or by measuring each board's own
  advert at 1 m.
- r3 is fine: -71 dBm at 1 m held, -61 resting. The hand cost it 10 dB.
- The far-end spots (S3, S4) are placed about 2 to 3 m short, towards the middle, under every
  model tried: the far boards' positions or hearing, not the fade, are the main error.
- Resting the beacon on a table instead of holding it changed r1 at 1 m from -54 to -60 and
  cut the live error at S1 from 1.0 m to 0.15 m: a held beacon is shaded by the hand and body.

## Phone walk (person beacon), 19:04 to 19:29 UTC

The S23 Ultra (`…:2:49335`, Shelfinder open, screen on) lying flat, screen up, at the same resting
spots and tables as the beacon. Medians in dBm, phone / beacon at that spot (difference):

| Spot | r1 | r2 | r3 | r4 |
|---|---|---|---|---|
| S1b | -61 / -60 (-1) | -72 / -78 (+6) | -73 / -75 (+2) | -73 / -75 (+2) |
| S2b | -72 / -85 (+13) | -65 / -65 (0) | -76 / -76 (0) | -66 / -79 (+13) |
| S3b | -71 / -65 (-6) | -71 / -68 (-3) | -68 / -61 (-7) | -56 / -71 (+15) |
| S4d (door closed) | -80 / -67 (-13) | -73 / -71 (-2) | -67 / -70 (+3) | -66 / -60 (-6) |
| S5 | -74 / -72 (-2) | -66 / -70 (+4) | -62 / -72 (+10) | -72 / -61 (-11) |
| S5 held at chest | -69 | -77 | -73 | -70 |

Mean difference +0.85 dB over 20 readings (median 0, spread 7.6 dB), so
`personPowerAt1m` = -58 + 0.85, about **-57**: applied via PUT /rooms/workshop. The phone is as
loud as the beacon on average but strongly directional: at S3b, 1 m from r3, r4 across the room
was loudest by 12 dB (Salem confirmed the spot and the phone's orientation). Held at chest height
it read 3.75 dB lower than flat on the table at S5, and 11 dB lower at r2 and r3 behind the
person. A first chest sample got nothing: the phone stops broadcasting when the screen locks or the
app leaves the foreground.

## Next

Tape r1's and r2's distance from their corners and r3/r4's distance from the far wall; look at
whether `hearsLowDb` should come from beacon readings instead of the boards' reciprocity (the
co-developer is on it); and try the per-channel beacon setup, which is meant to cut exactly the
multipath that flattens the far end.
