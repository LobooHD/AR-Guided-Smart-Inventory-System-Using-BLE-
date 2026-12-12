# Low latency for the local LLM and the object detection, 2026-12-06

Status: **web research only, nothing measured on Salem's PC or phone.** Asked by Salem on
2026-12-06: GPU scheduling, optimisation, low latency and fast response for both. Figures are
other people's measurements on an RTX 5090 or on other phones, read through a summarising
fetcher; check the page before quoting a number. UNVERIFIED for our setup until we measure.

## LLM: Qwen3.8 27B on the RTX 5090

Serve it with llama.cpp's own server. Reported settings and effects (KGP Talkie, one 5090,
Q4_K_M, medians of three runs, updated 2026-08-29; ai.rs, one 5090, 2026-08-22):

| Technique | Setting | Reported effect |
|---|---|---|
| Whole model on the GPU | `-ngl 999` | Required for everything below |
| Flash attention | `-fa on` | First token 0.46 s to 0.32 s, about 2.2 GB less memory |
| Built-in speculative decoding (MTP head) | `--spec-type draft-mtp --spec-draft-n-max 2` or 3 | 73.6 to 125-137 tokens/s (KGP); 66 to 147-159 (ai.rs). About 2.4 GB more memory |
| Thinking off or low | `--reasoning-effort low` / off per request | First answer token 1.44 s (default) to 0.21 s (off) |
| Small context | `-c 32768` or less | A full 32K prompt takes 11 s to read, a full 64K one 27 s; short prompts stay fast |
| Compressed attention cache | `--cache-type-k q8_0 --cache-type-v q8_0` (or q4_0) | Less memory, slightly faster; no quality loss seen on that page's tests |
| One request at a time | `-np 1` | Also avoids a reported vision out-of-memory error with the default 4 slots |

- Caveat on MTP with images: ai.rs found the image answers differed from run to run with MTP on
  (4 of 5 images, up to about 16 % of characters) while plain decoding was identical. KGP found
  text output identical. For a verdict that is kept as evidence, test this, or run verdicts
  without MTP and chat with it.
- The valid thinking levels are `xhigh`, `medium`, `low`; other values return HTTP 500 (KGP).
- Tom's Hardware (2026-09-08) reported vLLM on a single 5090 as a poor fit for this model
  (about 20 tokens/s, 32K context). Ollama's default flags are not the fast ones (KGP).
- Image cost: vision buffers add about 2.2 GB after the first image (ai.rs). llama.cpp cannot
  yet cache an encoded reference image (open PR 20228, per a Hugging Face forum thread of
  2026-04-03), so every reference photo is encoded again on each request.

Design rules that follow (Claude's proposals):
- Keep the system prompt and the tool definitions identical and first in every request, so the
  server reuses its cache and only reads the new part.
- Send the detector's crop of the tool, not the whole frame, and cap the image size.
- Fixed-format short answers with a token cap; stream the reasons to the screen.
- Keep the model loaded all the time; send one warm-up request at start.
- Quantisation: Q4 is the fastest; Q5 or Q6 gives better quality. With vision and MTP a Q6 run at
  65K context was reported at about 92 tokens/s within 32 GB. Decide by measuring.

## Object detection on the phone (Samsung S23 Ultra, Snapdragon 8 Gen 2)

- Ultralytics' own tests (issue 609 of the yolo-flutter-app repo, 2026-10-25, self-reported):
  YOLO26n at 640 pixels on LiteRT 2.3.0. On a Snapdragon 8 Elite Gen 5 phone: 2.7 ms on the
  neural chip (INT8), 6.6 ms on the GPU, 31.6 ms on the CPU. The neural chip was about 3 times
  faster than the same phone's GPU. The S23 Ultra was not tested; it is older and will be
  slower. The budget at 30 frames per second is 33 ms.
- A plain INT8 export lost accuracy (40.3 to 31.4 mAP); the mixed export with a float head kept
  it (39.2). FP16 is lossless and reaches the neural chip on Qualcomm.
- Two ways to run it in our app:
  1. Unity's Sentis package (`com.unity.ai.inference`, 2.6.1 seen; takes ONNX and LiteRT models;
     CPU or GPU only). Simplest, stays in Unity, but shares the GPU with the AR drawing.
  2. LiteRT inside the existing Kotlin plugin (`android/gp-native`), on the neural chip. More
     work, but the detector stops competing with the AR drawing for the GPU.
- Proposed: measure option 1 first; move to option 2 if the frame rate drops.
- Pipeline rules (Claude's proposals): take the camera image from ARCore without blocking, run
  the detector off the main thread, never wait for it before drawing, pin detections in 3D so
  labels stay locked between detections, detect less often while nothing changes.

## Sharing the PC's GPU

- If only the LLM runs on the PC (detection on the phone), there is nothing to schedule beyond a
  queue: one request at a time, chat ahead of background inspections.
- If the fixed camera's detector also runs on the PC, it needs under 1 GB and a few ms per frame
  with TensorRT (estimate, not measured), but it slows the LLM while both compute. Run that
  detector at 5 to 10 frames per second and call the LLM only when the scene changes.
- Budget the 32 GB on paper before choosing the quantisation: model, plus MTP (about 2.4 GB),
  plus vision (about 2.2 GB), plus context, plus the detector, plus what Windows itself uses.
- Do not train the detector while the LLM is loaded.

## Sources

kgptalkie.com/tutorials/llm-benchmarking/qwen-3-8-27b-llama-cpp-speed-settings;
ai.rs/ai-developer/qwen-3-8-27b-mtp-speculative-decoding;
github.com/ultralytics/yolo-flutter-app/issues/609;
discuss.huggingface.co/t/avoid-re-encoding-reference-images-in-vision-llm-when-comparison-criteria-are-user-defined/174897;
docs.unity3d.com/Packages/com.unity.ai.inference@2.6/manual/index.html;
the Tom's Hardware 5090 article of 2026-09-08 (via the model comparison note).
