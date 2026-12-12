# AI bench test, first run on the PC, 2026-12-11

Stage 1 of the AI plan ([ADR 0010](../adr/0010-local-ai-on-the-pc.md)), run on Salem's PC with
`ai/bench` at commit `35d67e1`. Result: **no-go, because the model missed almost all the damage
in the first damage test.** Everything else passed. Full report, log and camera output are on
the PC in `C:\Users\pc\Desktop\GP\ai-bench-results`.

## Setup (measured or read on the PC)

- RTX 5090, 32,607 MiB. Used: 2,888 before, 25,953 with the model loaded, 26,216 after the bench.
- llama.cpp b13159 (commit fad91a8ee), CUDA build, from the official zip in
  `C:\Users\pc\Desktop\GP\tools\llama.cpp` (winget only offers the Vulkan build).
- Model `bartowski/Qwen3.8-27B-GGUF:Q5_K_M` with its vision part, 21.9 GB, in
  `C:\Users\pc\.cache\huggingface\hub`. The download hung once at 11.6 of 20.9 GB; restarting
  it worked.
- Server: `llama-server -hf bartowski/Qwen3.8-27B-GGUF:Q5_K_M --alias qwen3.8-27b -ngl 999
  -fa on --jinja -np 1 -c 32768 --host 127.0.0.1 --port 8080`, with a key. No speculative
  decoding.
- Thinking: the request field `chat_template_kwargs: {enable_thinking: false}`. The log shows no
  thinking text and answers are fast. UNVERIFIED: the bench does not record hidden thinking.
- Node 24.19.0, Python 3.12.7, OpenCV 5.1.0, NVIDIA driver 621.01.

## Results

| Test | Result | Bar | Pass |
| --- | --- | --- | --- |
| Right tool call | 100 of 100 | 95 | yes |
| Valid second-look choice | 100 of 100 | 95 | yes |
| Two pictures in one request | both, in order | yes | yes |
| First word, slowest 5 % | 82 ms | under 2,000 ms | yes |
| Failed speed requests | 0 of 30 | 0 | yes |
| Good photos cleared | 21 of 21 | over half | yes |
| Damaged photos called good | 67 of 73 | 0 | **no** |
| Damaged photos flagged | 5 of 73 | over half | **no** |

Median speeds: first word 76 ms, a short answer 491 ms, 65 tokens per second, about 1.2 s per
photo. All at the model server on the PC.

Settled by this run: Qwen3.8 27B takes two pictures in one request; its tool calls on our seven
functions are right with thinking off; it fits the 5090 at Q5 with vision; speed is far inside
the plan's budgets.

## The damage test

94 photos of one tool, a drill, taken by Salem with the BCC950, in six scenarios. Shown one at
a time, with no reference photo and no list of what counts as damage.

| Scenario | Photos | Called good | Damaged | Unsure |
| --- | --- | --- | --- | --- |
| 1. Good, with bit | 21 | 21 | 0 | 0 |
| 2. No bit | 17 | 17 | 0 | 0 |
| 3. Bit, tape on stock | 12 | 12 | 0 | 0 |
| 4. Bit, tape on nozzle | 19 | 17 | 2 | 0 |
| 5. No bit, tape on stock | 13 | 12 | 0 | 1 |
| 6. No bit, tape on nozzle | 12 | 9 | 3 | 0 |

- Every "good" answer came with no findings. Where it flagged, it wrote "white tape or material
  wrapped around the head of the tool", "wrapped in white tape or a protective covering".
- One answer invented damage: "casing torn open and deformed". The casing is not torn.
- The drill fills roughly a quarter of the frame's width; Salem and a chair are in most photos.
  Mostly sharp and lit well enough; one clearly blurred (the one "unsure"). The tape is visible
  to a person in nearly all, the missing bit in most but not from behind.
- UNVERIFIED causes, to be tested by the rerun: no reference photo and no statement of what
  counts as damage (a drill without a bit looks like a normal drill); the tool too small in the
  frame.
- Next: the same 94 photos cropped to the drill, then against a good reference photo, then with
  the faults named (`npm run bench -- damage --reference ... --faults ...`).

## The camera (Logitech BCC950, camera 0)

- The standard pan and tilt controls (OpenCV's `CAP_PROP_PAN` and `CAP_PROP_TILT` over
  DirectShow) were not accepted. Other ways of driving the motors are not tried yet.
- Zoom (100 to 120), focus (0 to 20) and exposure (-5 to -4) were accepted and read back.
  Autofocus can be turned off. UNVERIFIED what each does to the picture: Salem moved during the
  test, so the before and after photos cannot be compared.
- 1920x1080 at 5 frames per second as first run; 30 once MJPG is set **after** the resolution.
  `camera_probe.py` now does that.
- The camera gives no picture while the Windows Camera app is open.
