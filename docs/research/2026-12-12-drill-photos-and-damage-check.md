# Drill photo sets and the damage check on them

Date: 2026-12-12. Everything here was reported from Salem's PC (photos, sorting and model runs);
none of it was re-measured elsewhere, and the photos are not in the repo.

## The photos

Two batches from a Galaxy S24 Ultra on 12 Dec, originals untouched, sorted copies in
`GP\drill-dataset` on the PC (manifest, splits, README there).

| Scenario | Batch 1 (11:05 to 11:24) | Batch 2 (11:43 to 11:52) |
|---|---|---|
| s1 bit in, no tape (good) | 99 | 113 |
| s2 no bit, no tape | 116 | 0 |
| s3 bit in, tape on stock | 34 | 71 |
| s4 bit in, tape on nozzle | 32 | 63 |
| s5 no bit, tape on stock | 70 | 92 |
| s6 no bit, tape on nozzle | 21 | 58 |
| Unsure | 0 | 7 |
| No drill in the photo | 0 | 3 |
| Total | 372 | 407 |

- Batch 1: 362 of 372 on one beige fabric, top-down, same light. All s6 photos are 200 MP and
  almost no others are, so photos are resized to one size before use.
- Batch 2: 16 distinct places (TV cabinet, cable basket, chair, desk, sofa, blanket, tray, glass
  table, floor and others); 51 close, 298 medium, 55 far; 65 partly hidden, 55 cut off, 20 blurry,
  7 dark (rough measures).

## Damage check on batch 1 (Qwen3.8 27B, bench kit, reference photo)

Photos resized to 1600 px on the long side and cropped to the drill. Truth: s1 good, s2 to s6 damaged.

| Run | Good cleared | Good flagged | Damaged flagged | Damaged called good | Unsure | Per photo |
|---|---|---|---|---|---|---|
| Reference A (11:05:42) | 98 of 98 | 0 | 271 of 273 | 2 | 0 | 0.99 s |
| Reference A + named faults | 96 of 98 | 2 | 271 of 273 | 2 | 0 | 0.94 s |
| Reference B (11:06:02) | 98 of 98 | 0 | 271 of 273 | 1 | 1 | 0.99 s |

- Every s2, s4, s5 and s6 photo was flagged in all three runs. The only misses were two s3 photos
  where the tape is barely or not at all in the picture (handle cut off by the frame).
- Naming the faults made it worse: it flagged two good photos (said the bit was missing; took the
  drill's own label for a sticker). The plain reference prompt is the one to use.
- Which good photo is the reference barely mattered.

What this means for the design: a look only counts if the whole tool is in the picture. A crop
that cuts the tool must be retaken, not judged.

Limits: one drill, two kinds of fault (tape, missing bit), phone photos, not the shelf camera.

## Detector split over both batches

Train 510, validation 123, test 139. The test set has two parts to report separately: 93 photos
from three places never used in training (cable basket, white round chair, glass table) and 46
batch 1 photos on the training fabric. Bursts stay in one split.

Still missing for the detector: s2 in new places, shelf-camera photos, photos with no drill (only 3)
or with other objects that could be mistaken for it, more partly hidden drills.
