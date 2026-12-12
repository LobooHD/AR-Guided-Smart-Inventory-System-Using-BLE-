using System;
using System.Collections.Generic;
using GP.Core.Domain;
using GP.UI.Components;
using Unity.InferenceEngine;
using UnityEngine;

namespace GP.Detection
{
    /// <summary>
    /// The drill detector (YOLO26 nano, trained on Salem's drill photos, exported to ONNX) run on the
    /// phone's GPU with Unity's Inference Engine. Each frame: the camera picture is turned upright and
    /// letterboxed into the model's square input on the GPU, converted to a tensor on the GPU, run, and
    /// only the small output is read back, without blocking the frame.
    /// The input side comes from the model file (640 as trained; a 416 export runs about 2.4 times
    /// fewer pixels), and both output layouts are read: the end-to-end one ([1, N, 6], a few hundred
    /// numbers) and the raw one ([1, 5, 8400], 42 000 numbers and duplicates removed on the CPU).
    /// The model file is not in git: put it at Assets/_Project/Resources/Detector/drill.onnx.
    /// </summary>
    public sealed class InferenceToolDetector : IToolDetector, IToolDetectorTimings
    {
        public const string ResourcePath = "Detector/drill";

        /// <summary>Which way up the tensor reads the texture. Checked in the Editor with the webcam;
        /// flip it if the boxes come out upside down.</summary>
        public static CoordOrigin Origin = CoordOrigin.TopLeft;

        /// <summary>Editor aid: writes the first square input to persistentDataPath/detector-input.png.</summary>
        public static bool DumpFirstInput;

        /// <summary>Gives the detector only the centre square of the frame, which is all the live preview
        /// shows and all the check accepts, instead of the whole frame with grey bars: more of the input
        /// on the tool. False goes back to the whole frame, letterboxed.</summary>
        // Off until measured on the phone: the centre square shows the tool about 1.5 times larger than the
        // training photos did, and the 99.6% box match on the PC was checked with the whole frame.
        public static bool SquareOnly = false;

        /// <summary>For trying another backend on a phone (GPUPixel, CPU) against the default. Null: GPUCompute
        /// when the phone has compute shaders, else the CPU.</summary>
        public static BackendType? Backend;

        /// <summary>0: each detection is handed to the GPU in one go (the least delay). Above 0: that many
        /// layers a frame, so no single frame carries the whole model. Try 60-120 when the log's
        /// "frames ... slow" count is high while a tool is in view; each extra frame adds 33 ms to the box.</summary>
        public static int LayersPerFrame = 0;

        private static readonly Color LetterBoxGrey = new Color(114 / 255f, 114 / 255f, 114 / 255f, 1);

        private readonly Worker _worker;
        private readonly Tensor<float> _input;
        private readonly RenderTexture _square;
        private readonly int _size;
        private readonly System.Diagnostics.Stopwatch _clock = new System.Diagnostics.Stopwatch();
        private int[] _shape;
        private float[] _values;
        private System.Collections.IEnumerator _warming;
        private readonly WarmUpPacer _pacer = new WarmUpPacer();
        private int _warmFrames, _warmLayers;
        private static ResourceRequest _preload;

        /// <summary>
        /// Starts reading the model file in the background (Unity reads and unpacks it off the main
        /// thread), so <see cref="Create"/> finds it ready instead of reading 9 MB on a frame.
        /// </summary>
        public static void Preload()
        {
            if (_preload != null) return;
            try
            {
                _preload = Resources.LoadAsync<ModelAsset>(ResourcePath);
            }
            catch (Exception e)
            {
                Debug.LogException(e);
            }
        }

        /// <summary>True once <see cref="Preload"/> has finished (or was never asked for).</summary>
        public static bool Preloaded => _preload == null || _preload.isDone;
        private readonly System.Diagnostics.Stopwatch _warmClock = new System.Diagnostics.Stopwatch();
        private bool _ready;
        private bool _disposed;
        private bool _released;
        private bool _dumped;

        public static IToolDetector Create()
        {
            try
            {
                var clock = System.Diagnostics.Stopwatch.StartNew();
                var preloaded = _preload != null && _preload.isDone;
                var asset = preloaded ? _preload.asset as ModelAsset : null;
                if (asset == null) asset = Resources.Load<ModelAsset>(ResourcePath);
                if (asset == null) return new NullToolDetector("The tool detector isn't in this build of the app.");
                var assetMs = clock.ElapsedMilliseconds;
                var detector = new InferenceToolDetector(asset);
                // Which of the three steps holds the frame up, to know what is worth moving (2026-12-12).
                Debug.Log($"[live-perf] detector loaded in {clock.ElapsedMilliseconds} ms: file {assetMs} ms{(preloaded ? " (read ahead)" : "")}, " +
                          $"model {detector._modelMs} ms, worker {detector._workerMs} ms ({detector._size} px, {detector._backend})");
                return detector;
            }
            catch (Exception e)
            {
                Debug.LogException(e);
                return new NullToolDetector("The tool detector couldn't start on this phone.");
            }
        }

        private InferenceToolDetector(ModelAsset asset)
        {
            var clock = System.Diagnostics.Stopwatch.StartNew();
            var model = ModelLoader.Load(asset);
            _modelMs = clock.ElapsedMilliseconds;
            // The GPU when the phone has compute shaders (every Vulkan/GLES 3.1 phone); the CPU only as a last resort.
            _size = InputSideOf(model);
            _backend = Backend ?? (SystemInfo.supportsComputeShaders ? BackendType.GPUCompute : BackendType.CPU);
            clock.Restart();
            _worker = new Worker(model, _backend);
            _workerMs = clock.ElapsedMilliseconds;
            _input = new Tensor<float>(new TensorShape(1, 3, _size, _size));
            _square = new RenderTexture(_size, _size, 0, RenderTextureFormat.ARGB32);
            _square.Create();
        }

        private BackendType _backend;
        private readonly long _modelMs, _workerMs;

        public bool IsReady => _ready;

        // The first run on an empty picture builds the GPU programs and the buffers. Done layer by
        // layer, a few each frame, so the screen never freezes for it (it froze for seconds, 2026-12-12).
        // Its output is never read.
        public void Prepare(bool urgent = false)
        {
            if (_ready || _disposed) return;
            if (_warming == null)
            {
                _warmClock.Restart();
                // The two GPU programs every detection uses before the model: the upright draw and the
                // picture-to-tensor step. Built here on a blank picture, not on the first real frame.
                UprightBlit.Draw(Texture2D.blackTexture, _square, 0, false, 1f, _size / 2f, _size / 2f, LetterBoxGrey);
                TextureConverter.ToTensor(_square, _input, new TextureTransform().SetCoordOrigin(Origin));
                _warming = _worker.ScheduleIterable(_input);
                _warmFrames = _warmLayers = 0;
                return;
            }
            // The GPU programs are built on the render thread, so the main thread's clock alone would
            // let hundreds of layers through in one frame. The pacer counts layers and backs off when
            // the frame before ran late; the 8 ms is a second limit for a slow main thread.
            var target = Application.targetFrameRate > 0 ? 1f / Application.targetFrameRate : 1f / 30f;
            var layers = _pacer.Next(Time.unscaledDeltaTime, target, urgent);
            var frame = System.Diagnostics.Stopwatch.StartNew();
            _warmFrames++;
            for (var i = 0; i < layers && frame.Elapsed.TotalMilliseconds < 8; i++)
            {
                _warmLayers++;
                if (_warming.MoveNext()) continue;
                _warming = null;
                _ready = true;
                Debug.Log($"[live-perf] detector ready after {_warmClock.ElapsedMilliseconds} ms of warm-up ({_warmLayers} layers over {_warmFrames} frames)");
                return;
            }
        }

        // The model file's own input side, so a model exported at another size needs no code change.
        private static int InputSideOf(Model model)
        {
            try
            {
                var shape = model.inputs[0].shape;
                if (shape.rank == 4 && shape.IsStatic())
                {
                    int height = shape.Get(2), width = shape.Get(3);
                    if (height == width && height >= 32) return height;
                }
            }
            catch (Exception e)
            {
                Debug.LogException(e);
            }
            return ToolDetection.InputSize;
        }

        public int InputSide => _size;
        public float MainThreadMs { get; private set; }

        public bool IsAvailable => !_disposed;
        public string Unavailable => _disposed ? "The tool detector was stopped." : null;
        public bool Busy { get; private set; }
        public float LastMs { get; private set; }

        public async void Detect(WebCamTexture camera, Action<IReadOnlyList<DetectedBox>, int, int> done)
        {
            if (Busy || _disposed || !_ready || camera == null || !camera.isPlaying || camera.width < 32 || camera.height < 32) return;
            Busy = true;
            _clock.Restart();
            try
            {
                var angle = camera.videoRotationAngle;
                var (frameWidth, frameHeight) = ToolDetection.Upright(camera.width, camera.height, angle);
                // What the detector looks at: the centre square (seenWidth = seenHeight), or the whole frame.
                int seenWidth = frameWidth, seenHeight = frameHeight, offsetX = 0, offsetY = 0;
                if (SquareOnly)
                {
                    (seenWidth, offsetX, offsetY) = ToolDetection.CentreSquare(frameWidth, frameHeight);
                    seenHeight = seenWidth;
                }
                DrawUpright(camera, angle, camera.videoVerticallyMirrored, seenWidth, seenHeight);
                TextureConverter.ToTensor(_square, _input, new TextureTransform().SetCoordOrigin(Origin));
                if (LayersPerFrame <= 0)
                {
                    _worker.Schedule(_input);
                    MainThreadMs = (float)_clock.Elapsed.TotalMilliseconds;
                }
                else
                {
                    // Spread over frames: each frame hands the GPU only part of the model.
                    var steps = _worker.ScheduleIterable(_input);
                    var waited = 0.0;
                    var n = 0;
                    while (steps.MoveNext())
                    {
                        if (++n % LayersPerFrame != 0) continue;
                        var before = _clock.Elapsed.TotalMilliseconds;
                        await Awaitable.NextFrameAsync();
                        if (_disposed) return;
                        waited += _clock.Elapsed.TotalMilliseconds - before;
                    }
                    // The waits for the next frame are not the main thread's work.
                    MainThreadMs = (float)(_clock.Elapsed.TotalMilliseconds - waited);
                }
                var output = _worker.PeekOutput() as Tensor<float>;
                if (output == null) return;
                using var cpu = await output.ReadbackAndCloneAsync();
                if (_disposed) return;
                if (_shape == null || _shape.Length != cpu.shape.rank) _shape = new int[cpu.shape.rank];
                for (var i = 0; i < _shape.Length; i++) _shape[i] = cpu.shape[i];
                var boxes = ToolDetection.Decode(Values(cpu), _shape, seenWidth, seenHeight, ToolDetection.ShowScore, _size);
                if (offsetX != 0 || offsetY != 0)
                    for (var i = 0; i < boxes.Count; i++) boxes[i] = boxes[i].Shifted(offsetX, offsetY);
                LastMs = (float)_clock.Elapsed.TotalMilliseconds;
                done(boxes, frameWidth, frameHeight);
            }
            catch (Exception e)
            {
                Debug.LogException(e);
            }
            finally
            {
                Busy = false;
                // Stopped while this frame was on the GPU: free it now that nothing uses it.
                if (_disposed) Release();
            }
        }

        // The output's numbers in a buffer kept between results: a fresh array each time was 168 KB
        // of garbage per result (42 000 numbers), 2.5 MB a second at 15 results a second.
        private float[] Values(Tensor<float> cpu)
        {
            var span = cpu.AsReadOnlySpan();
            if (_values == null || _values.Length != span.Length) _values = new float[span.Length];
            span.CopyTo(_values);
            return _values;
        }

        // Turns the camera picture upright (the same angle the preview uses) and letterboxes it,
        // all on the GPU: no pixels pass through the CPU.
        // seenWidth × seenHeight is the part of the upright frame, around its centre, that fills the input;
        // anything beyond it falls outside the texture.
        private void DrawUpright(Texture camera, int angle, bool mirrored, int seenWidth, int seenHeight)
        {
            var (scale, _, _) = ToolDetection.LetterBox(seenWidth, seenHeight, _size);
            UprightBlit.Draw(camera, _square, angle, mirrored, scale, _size / 2f, _size / 2f, LetterBoxGrey);
            if (DumpFirstInput && !_dumped)
            {
                _dumped = true;
                var before = RenderTexture.active;
                RenderTexture.active = _square;
                var copy = new Texture2D(_size, _size, TextureFormat.RGB24, false);
                copy.ReadPixels(new Rect(0, 0, _size, _size), 0, 0);
                copy.Apply();
                RenderTexture.active = before;
                System.IO.File.WriteAllBytes(System.IO.Path.Combine(Application.persistentDataPath, "detector-input.png"), copy.EncodeToPNG());
                UnityEngine.Object.Destroy(copy);
            }
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            // A frame still reading back would use the worker after it was freed; it frees it when done.
            if (!Busy) Release();
        }

        private void Release()
        {
            if (_released) return;
            _released = true;
            _worker?.Dispose();
            _input?.Dispose();
            if (_square != null)
            {
                _square.Release();
                UnityEngine.Object.Destroy(_square);
            }
        }
    }
}
