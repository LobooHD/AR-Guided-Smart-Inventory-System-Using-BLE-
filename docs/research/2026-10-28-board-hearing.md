# How each board hears: board pairs against a beacon at known spots (2026-10-28)

Why the service stopped setting `hearsLowDb` from the boards hearing each other, and what
replaced it. Data: the home room walk of 2026-10-28 (room 3.89 x 6.43 m, boards high on the
walls, one beacon; the walk's write-up is on the laptop at
`docs/research/2026-10-28-home-room-walk.md`).

## The board-pair offset can't measure hearing

What board A reads of board B is B's sending power + B's antenna + the path + A's antenna + A's
reading bias. An antenna gains the same sending as receiving, so in "A hears B" minus "B hears A"
both antennas and the path cancel. What is left is (A's reading bias − A's sending power) −
(B's reading bias − B's sending power). So:

- A board on metal or behind a door frame, whose antenna is worse both ways, does not show.
- A board that sends loud looks exactly like a board that hears low (test in `layout.test.ts`).

A beacon heard by a board depends only on that board's antenna and reading bias, which is what
`hearsLowDb` corrects. The board-pair number was being applied to it anyway, every 30 s.

## What the beacon says in the home room

`hearingFromSpots` (`receivers/service/src/hearing.ts`) fits, from readings at known spots, one
offset per board plus the beacon's level at each spot (a hand or a turn moves every board at
once), offsets summing to zero. On the walk's five good spots (S1b, S2b and S5 resting; S3 and S4
held):

| Model | Board offsets from the beacon (r1, r2, r3, r4) | Spread left per board |
|---|---|---|
| -46 dBm, 3.6 (live) | +1, 0, +1, -1 dB | 4.6 to 6 dB |

The board pairs had given r4 -8 dB. The beacon finds no board more than about 1 dB off, but each
board's readings still stray 4 to 6 dB from the model from spot to spot. So the errors come from
the spots (reflections, the beacon's own antenna, a hand), not from a board hearing high or low,
and a per-board offset can't remove them. Fix errors over the five spots, live model:

| Offsets | Mean | S1b | S2b | S3 | S4 | S5 |
|---|---|---|---|---|---|---|
| Board pairs (r1 2, r2 3, r3 1, r4 -8) | 1.52 m | 0.49 | 0.73 | 3.14 | 3.04 | 0.19 |
| All 0 | 1.76 m | 1.02 | 1.37 | 2.44 | 1.88 | 2.10 |
| From the beacon, fitted on the same spots | 1.74 m | 0.97 | 1.35 | 2.53 | 1.97 | 1.88 |
| From the beacon, each spot left out of its own fit | 2.02 m | 1.10 | 1.58 | 2.96 | 2.28 | 2.19 |

The board-pair offsets score best on these five spots, mostly because they fix S5, while doubling
the error at the far end. With five spots, two of them held, that is not evidence either way;
UNVERIFIED whether r4's -8 dB helps in general. Five spots can't pin a per-board offset when the
spot-to-spot spread is 5 dB.

## What changed

- The board-pair figure is only logged ("send-against-hear spread ... (not applied)").
- `POST /rooms/{id}/hearing` takes spots and answers the offsets, the spread left per board and
  `consistent` (every board within 3 dB). `"apply": true` saves them.
- Values already in `rooms.json` stay until replaced.

## Next

S3 and S4 again with the beacon resting, and two or three more spots along the long walls; then
run the endpoint without `apply` and decide from `consistent`.
