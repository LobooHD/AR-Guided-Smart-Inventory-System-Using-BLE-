# Drill detector v2: more varied photos (2026-12-12)

Follow-up to [the v1 note](2026-12-12-drill-detector-v1.md). Run on Salem's PC (RTX 5090), reported
by the PC session; numbers below are from its `compare_v2.json` (in `GP\detector-runs`, not in git).

## What changed

- Added the usable drill photos from the "no drill" batch that actually showed the drill: 81 kept
  after checking every box by eye (2 boxes fixed to leave out the hand, 13 photos dropped as too
  blurred or showing only a sliver). 6 taken next to the white round chair (a held-out place) went
  to an extra test list; 54 to training, 21 to validation.
- Two models: **v2** (YOLO26n, nano, same size as v1) and **v2s** (the small model).
- Same test photos as v1.

## Results on places never seen in training (92 drill photos, 20 no-drill photos)

| | v1 | v2 (nano) | v2s (small) |
|---|---|---|---|
| mAP50 / mAP50-95 | 0.978 / 0.770 | 1.000 / 0.855 | 1.000 / 0.854 |
| Found at confidence 0.25 | 72 (20 missed) | 89 (3 missed) | 92 (0 missed) |
| Cable basket (50) | 30 | 47 | 50 |
| White round chair (31) | 31 | 31 | 31 |
| Glass table (11) | 11 | 11 | 11 |
| False boxes on no-drill photos (20) | 0 | 0 | 0 |
| Extra list, hand-held by the chair (6) | 4 | 6 | 5 |

Training-place fabric photos (46): all three found all 46; v1 and v2 each drew one extra box on one
photo at 0.25, v2s none.

## Speed on the 5090 (one image at a time, about ±2 ms between runs)

| | v1 | v2 | v2s |
|---|---|---|---|
| Per photo, total | 5.6 ms | 7.8 ms | 7.4 ms |
| Model alone | 4.4 ms | 6.6 ms | 5.0 ms |
| ONNX file | 9.8 MB | 9.8 MB | 38.1 MB |

v1 and v2 are the same architecture, so the gap between them is measurement noise.

## Reading

- The cable-basket gain came only from the more varied new photos (dark rooms, hand-held, cluttered
  desks); no cable-basket photo is in training.
- Suggested use: **v2s on the PC** (shelf camera, checking app photos), **v2 nano for the phone**.
  The phone format still needs a Linux export or Salem's OK to add ncnn.
- **Caveat:** the test is small: 3 held-out places, one house, one drill, one day's light. "50 of 50"
  in the cable basket is not proof. More photos of the drill in clutter in other rooms would make it
  more trustworthy.
