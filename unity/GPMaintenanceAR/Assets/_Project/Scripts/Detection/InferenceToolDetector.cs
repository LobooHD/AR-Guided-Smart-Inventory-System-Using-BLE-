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
    /// letterboxed into a 640 × 640 texture on the GPU, converted to a tensor on the GPU, run, and only
    /// the small output is read back, without blocking the frame.
    /// The model file is not in git: put it at Assets/_Project/Resources/Detector/drill.onnx.
    /// </summary>
    public sealed class InferenceToolDetector : IToolDetector
    {
        public const string ResourcePath = "Detector/drill";

        /// <summary>Which way up the tensor reads the texture. Checked in the Editor with the webcam;
        /// flip it if the boxes come out upside down.</summary>
        public static CoordOrigin Origin = CoordOrigin.TopLeft;

        /// <summary>Editor aid: writes the first square input to persistentDataPath/detector-input.png.</summary>
        public static bool DumpFirstInput;

        private static readonly Color LetterBoxGrey = new Color(114 / 255f, 114 / 255f, 114 / 255f, 1);

        private readonly Worker _worker;
        private readonly Tensor<float> _input;
        private readonly RenderTexture _square;
        private bool _disposed;
        private bool _dumped;

        public static IToolDetector Create()
        {
            try
            {
                var asset = Resources.Load<ModelAsset>(ResourcePath);
                if (asset == null) return new NullToolDetector("The tool detector isn't in this build of the app.");
                return new InferenceToolDetector(asset);
            }
            catch (Exception e)
            {
                Debug.LogException(e);
                return new NullToolDetector("The tool detector couldn't start on this phone.");
            }
        }

        private InferenceToolDetector(ModelAsset asset)
        {
            var model = ModelLoader.Load(asset);
            // The GPU when the phone has compute shaders (every Vulkan/GLES 3.1 phone); the CPU only as a last resort.
            _worker = new Worker(model, SystemInfo.supportsComputeShaders ? BackendType.GPUCompute : BackendType.CPU);
            _input = new Tensor<float>(new TensorShape(1, 3, ToolDetection.InputSize, ToolDetection.InputSize));
            _square = new RenderTexture(ToolDetection.InputSize, ToolDetection.InputSize, 0, RenderTextureFormat.ARGB32);
            _square.Create();
        }

        public bool IsAvailable => !_disposed;
        public string Unavailable => _disposed ? "The tool detector was stopped." : null;
        public bool Busy { get; private set; }
        public float LastMs { get; private set; }

        public async void Detect(WebCamTexture camera, Action<IReadOnlyList<DetectedBox>, int, int> done)
        {
            if (Busy || _disposed || camera == null || !camera.isPlaying || camera.width < 32 || camera.height < 32) return;
            Busy = true;
            var started = Time.realtimeSinceStartup;
            try
            {
                var angle = camera.videoRotationAngle;
                var (frameWidth, frameHeight) = ToolDetection.Upright(camera.width, camera.height, angle);
                DrawUpright(camera, angle, camera.videoVerticallyMirrored, frameWidth, frameHeight);
                TextureConverter.ToTensor(_square, _input, new TextureTransform().SetCoordOrigin(Origin));
                _worker.Schedule(_input);
                var output = _worker.PeekOutput() as Tensor<float>;
                if (output == null) return;
                using var cpu = await output.ReadbackAndCloneAsync();
                if (_disposed) return;
                var shape = new int[cpu.shape.rank];
                for (var i = 0; i < shape.Length; i++) shape[i] = cpu.shape[i];
                var boxes = ToolDetection.Decode(cpu.DownloadToArray(), shape, frameWidth, frameHeight);
                LastMs = (Time.realtimeSinceStartup - started) * 1000f;
                done(boxes, frameWidth, frameHeight);
            }
            catch (Exception e)
            {
                Debug.LogException(e);
            }
            finally
            {
                Busy = false;
            }
        }

        // Turns the camera picture upright (the same angle the preview uses) and letterboxes it,
        // all on the GPU: no pixels pass through the CPU.
        private void DrawUpright(Texture camera, int angle, bool mirrored, int frameWidth, int frameHeight)
        {
            var size = ToolDetection.InputSize;
            var (scale, _, _) = ToolDetection.LetterBox(frameWidth, frameHeight, size);
            var before = RenderTexture.active;
            RenderTexture.active = _square;
            GL.PushMatrix();
            GL.LoadPixelMatrix(0, size, size, 0);
            GL.Clear(false, true, LetterBoxGrey);
            GL.MultMatrix(Matrix4x4.TRS(new Vector3(size / 2f, size / 2f, 0), Quaternion.Euler(0, 0, angle), new Vector3(1, mirrored ? -1 : 1, 1)));
            float w = camera.width * scale, h = camera.height * scale;
            Graphics.DrawTexture(new Rect(-w / 2, -h / 2, w, h), camera);
            GL.PopMatrix();
            if (DumpFirstInput && !_dumped)
            {
                _dumped = true;
                var copy = new Texture2D(size, size, TextureFormat.RGB24, false);
                copy.ReadPixels(new Rect(0, 0, size, size), 0, 0);
                copy.Apply();
                System.IO.File.WriteAllBytes(System.IO.Path.Combine(Application.persistentDataPath, "detector-input.png"), copy.EncodeToPNG());
                UnityEngine.Object.Destroy(copy);
            }
            RenderTexture.active = before;
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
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
