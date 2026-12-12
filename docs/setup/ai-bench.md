# The AI bench test on the PC

Stage 1 of the AI plan: find out whether Qwen3.8 27B and the shelf camera can do the job,
before anything is built on them. It ends with a go or no-go. Everything runs on the PC with the
RTX 5090; nothing leaves it. See [ADR 0010](../adr/0010-local-ai-on-the-pc.md).

First run on the PC: 2026-12-11, see
[the result](../research/2026-12-11-ai-bench-first-run.md). The commands below are the ones that
worked there.

## 1. What you need

- Node.js 22.12 or newer.
- llama.cpp for Windows with CUDA (`llama-server.exe`): the official CUDA zip from the
  llama.cpp releases. `winget install llama.cpp` gives the Vulkan build, which is not the one
  we tested.
- About 25 GB of free disk for the model.
- For the camera test: Python 3 with `pip install opencv-python`, and the Logitech BCC950
  plugged in.
- For the damage test: about 10 photos of dummy tools in good condition and 10 with damage,
  taken **with the shelf camera at the shelf**, not with a phone.

## 2. Start the model server

```
set LLAMA_API_KEY=<make up a long random key>
llama-server -hf bartowski/Qwen3.8-27B-GGUF:Q5_K_M --alias qwen3.8-27b ^
  -ngl 999 -fa on --jinja -np 1 -c 32768 ^
  --host 127.0.0.1 --port 8080 --api-key %LLAMA_API_KEY%
```

- `--host 127.0.0.1` keeps the server on this PC. The bench refuses any other address.
- `-np 1`: one request at a time (the notes report an out-of-memory error with images otherwise).
- Leave speculative decoding (`--spec-type draft-mtp`) off for the first run.
- The download is about 22 GB. If it stops part-way, start the command again; it resumes.
- Tested with llama.cpp b13159. Write down the build number you use: it is pinned once the
  bench passes.

## 3. Run the bench

```
cd ai\bench
npm ci
copy bench.config.example.json bench.config.json
npm run bench -- all --photos D:\shelf-photos
```

`D:\shelf-photos` holds two folders, `good` and `damaged`. One test at a time also works:
`npm run bench -- tools`, `look`, `images`, `damage`, `speed`.

| Test | What it asks | Bar |
| --- | --- | --- |
| `tools` | 100 scripted questions; does the model make the one right function call? | 95 of 100 |
| `look` | 100 first-look descriptions; does it pick a valid second look? | 95 of 100 |
| `images` | A red and a blue picture; does it see both, in order? | yes |
| `damage` | Your photos, one look each; can it see the damage at all? | no damaged photo called good; more than half of each kind right |
| `speed` | 30 short questions; time to the first word | slowest 5 % under 2 s |

The result is printed and saved in `ai/bench/results/<time>/report.md`, with every question
and answer in `log.jsonl` next to it. Results are not committed automatically; copy the report
into `docs/research/` when a run is worth keeping.

## 4. Thinking

`bench.config.json` sends `"chat_template_kwargs": {"enable_thinking": false}` with every
request. On 2026-12-11 the log showed no thinking text and the first word came in about 80 ms,
so it appears to work for Qwen3.8; the bench cannot see hidden thinking.

## 4a. The damage test against a reference photo

A drill with no bit looks like a normal drill unless the model is shown the complete one. To
show each photo after a reference photo of the good tool, and to say what counts as damage:

```
npm run bench -- damage --photos D:\shelf-photos --reference D:\shelf-photos\good\s1-ref.jpg --faults "tape on the tool; no bit in the chuck"
```

The reference photo is left out of the test. A file name that starts with a group and a dash
(`s4-...jpg`) is reported per group.

## 5. The camera

```
python camera_probe.py --save probe
```

It reports the real resolution and frame rate, then tries pan, tilt, zoom, focus and exposure
and says which the camera accepts and whether the value reads back. Compare `probe\start.jpg`
with each `*-moved.jpg`: a control only counts if the picture changed, so keep the scene still
while it runs, and close the Windows Camera app first (the camera gives no picture while it is
open).

## 6. What to send back

`report.md`, `log.jsonl`, the camera probe's output and its photos, and the llama.cpp build
number. A no-go on `tools`, `look` or `damage` means trying the fallback model before stage 2.
