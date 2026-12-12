# Drill detector, first training (v1)

Date: 2026-12-12. Trained and measured on Salem's PC (RTX 5090); numbers reported from there, not
re-measured elsewhere. Dataset and model are on the PC (`GP\drill-dataset`, `GP\detector-runs\drill-v1`),
not in the repo. Photo sets: `2026-12-12-drill-photos-and-damage-check.md`.

## Data

- 776 drill photos with one box each (class `power_drill`: body, grip, battery, chuck, bit, tape).
  Boxes proposed by Qwen3.8 27B, every one checked by eye on contact sheets, none needed fixing,
  3 photos left out. Box covers 2.3% to 58% of the frame.
- 133 no-drill photos (of 227 sent as "no drill"; 94 of those do show the drill and were set aside).
- Split: 607 train, 144 validation, 158 test. Bursts stay in one split. Three places (cable basket,
  white round chair, glass table) appear only in the test split. Checked by group, file name and place.

## Training

YOLO26n (Ultralytics 8.4.234, PyTorch 2.11, CUDA), 640 px, pretrained weights, default
augmentation, fixed seed, early stopping: stopped after 63 epochs, best at 43, about 3 minutes.

## Test results

| | Unseen places (92 drill, 20 no-drill) | Training fabric (46) |
|---|---|---|
| mAP50 / mAP50-95 | 0.98 / 0.77 | 1.00 / 0.99 |
| Found at confidence 0.25 | 72 of 92, 1 false box | 46 of 46, 1 false box |
| Found at confidence 0.70 | 57 of 92, 0 false boxes | 46 of 46, 0 false boxes |

By unseen place at 0.25: white round chair 31 of 31, glass table 11 of 11, **cable basket 31 of 50**.
All 20 misses are the drill among black cables that look like its grip (scores 0.02 to 0.24).
No false box on any no-drill test photo.

Reading it honestly: the training-fabric score says little (near copies of training photos). The
number that counts is 72 of 92 (78%) in unseen places at 0.25, with the weakness in clutter. The
high mAP50 next to that recall means the drill is usually ranked first but with a low score, so
the threshold matters. 0.70 was best on validation and is wrong for new places; use about 0.25.

## Speed and exports

- PyTorch on the 5090: 5.4 ms per image (4.2 ms model). ONNX (9.8 MB): 9.1 ms through ONNX Runtime GPU.
- Phone formats were **not** produced: Ultralytics' LiteRT/TFLite export does not run on Windows
  ("only supported on Linux x86 and macOS"), and the NCNN export needs a package that was not installed.

## Limits

One drill, one class, three unseen places in the same house, phone photos only, no shelf camera.

## Next

Add the 94 set-aside drill photos (hand-held, dark), more photos of the drill in clutter, shelf-camera
photos; export for the phone on Linux.
