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

A beacon heard by a board depends on that board's antenna in the beacon's direction and its
reading bias, which is what `hearsLowDb` corrects, to the extent the antenna hears alike in every
direction. The board-pair number was being applied to it anyway, every 30 s. (The cancelling
assumes both directions were heard on the same channel and that RSSI is linear in dB; the
boards average over all three channels, so it holds roughly.)

## What the beacon says in the home room

`hearingFromSpots` (`receivers/service/src/hearing.ts`) fits, from readings at known spots, one
offset per board plus the beacon's level at each spot (a hand or a turn moves every board at
once), offsets summing to zero. On the five spots with the beacon resting (S1b, S2b, S3b, S4b,
S5; held runs read up to 10 dB low from hand shading, so they are left out), with the live model
-58 dBm / 3.5:

| Board | r1 | r2 | r3 | r4 |
|---|---|---|---|---|
| Offset from the board pairs (live) | +2 | +3 | +1 | -8 dB |
| Offset from the beacon | 0 | 0 | 0 | 0 dB |
| Spread left in its readings | 7.0 | 4.8 | 4.2 | 6.6 dB |

The beacon finds no board hearing high or low, but every board's readings stray 4 to 7 dB from
the model from spot to spot. So the errors come from the spots, not from a board, and a per-board
offset can't remove them. Fix errors over the five spots:

| Offsets | Mean | S1b | S2b | S3b | S4b | S5 |
|---|---|---|---|---|---|---|
| Board pairs, live (r1 2, r2 3, r3 1, r4 -8; not zero-sum, as the service only rewrote a value that moved 2 dB) | 1.51 m | 0.07 | 0.73 | 3.32 | 3.18 | 0.23 |
| All 0 (what the beacon fit gives) | 1.75 m | 0.95 | 1.36 | 2.91 | 2.62 | 0.92 |
| From the beacon, each spot left out of its own fit | 2.04 m | 1.14 | 1.59 | 3.23 | 3.08 | 1.17 |

The board-pair offsets score better on these five spots, mostly at the front and the centre,
and worse at the far end. Five spots with 5 dB of scatter can't show whether that holds
elsewhere; UNVERIFIED. The service keeps whatever is in `rooms.json`, so nothing changes in the
room until someone applies new values.

## What the scatter looks like

Fitting all 20 readings (5 spots x 4 boards) by slant distance alone gives a fade of only 13 dB
per tenfold distance (exponent 1.3) with 5.9 dB left over. Readings at about the same slant
distance differ by up to 19 dB (3.1 to 3.5 m: -66, -71, -78, -85). A board reads the beacon
6 m away nearly as loud as 2 m away, which is why far tools are pulled towards the middle.

Two causes fit that, and twenty readings can't tell them apart. One is reflections along the
long room. The other is each board's antenna hearing poorly straight down: the near spots sit
55 to 63 degrees below their board, the far ones 15 to 20 degrees. Both are UNVERIFIED. To check
the second, read the beacon 1 m from a board level with it, then 1 m straight below it. If below
reads much lower, boards mounted nearer tool height (or tilted) would help more than any offset.

## r4 on its own

Taking out each spot's beacon level with the other three boards, r4 averages where the model
puts it (-0.2 dB) but strays 8.8 dB from spot to spot: +3.5, +6.2, -10.2, -11.0 and +10.7 dB at
S1b, S2b, S3b, S4b and S5. It reads loud in the middle and quiet next to its own corner. Letting
its position float, its readings fit best at (1.8, 3.0), with 2.9 dB left; the other boards gain
only about 1.6 dB from the same freedom. So r4 behaves as if mounted mid-left, or blocked towards
its corner: no offset can fix that. UNVERIFIED cause; checks asked of Salem: which board drops out
when the far-left one is unplugged, where r4 is and what is next to it, then r4 and r2 swapped.

## What changed

- The board-pair figure is only logged ("send-against-hear spread ... (not applied)").
- `POST /rooms/{id}/hearing` takes four or more spots and answers the offsets, the spread left
  per board (scaled for what the fit soaks up) and `consistent` (every board within 3 dB).
  `"apply": true` saves them, and is refused while `consistent` is false unless `"force": true`.
- Values already in `rooms.json` stay until replaced.

## Next

Two or three more resting spots along the long walls, run the endpoint without `apply`, and
decide from `consistent`; and the level-against-below check above.
