using System;
using System.Collections.Generic;
using GP.Core.Domain;
using UnityEngine;

namespace GP.UI.Components
{
    /// <summary>
    /// The drill detector running on the phone, for the live camera check: finds the tool in the
    /// camera's current frame and hands back its boxes. The model only says where a tool is and how
    /// sure it is; it never names or judges it (the damage check stays on the workshop PC).
    /// </summary>
    public interface IToolDetector : IDisposable
    {
        /// <summary>False when this build or phone can't run it; <see cref="Unavailable"/> says why.</summary>
        bool IsAvailable { get; }

        string Unavailable { get; }

        /// <summary>A frame is being worked on; the next one waits.</summary>
        bool Busy { get; }

        /// <summary>How long the last frame took, in milliseconds, from the picture to the boxes.</summary>
        float LastMs { get; }

        /// <summary>
        /// False until the model has run once: its first run builds the GPU programs, which takes
        /// seconds. <see cref="Prepare"/> does that a little each frame, so nothing freezes.
        /// </summary>
        bool IsReady { get; }

        /// <summary>Does the next part of the first run; call it once a frame until <see cref="IsReady"/>.
        /// urgent: the person is waiting for the live view, so do more each frame.</summary>
        void Prepare(bool urgent = false);

        /// <summary>
        /// Starts one detection on the camera's current frame. done gets the boxes in upright-frame
        /// pixels, best first, and the upright frame's width and height. Called on the main thread;
        /// does nothing while <see cref="Busy"/>.
        /// </summary>
        void Detect(WebCamTexture camera, Action<IReadOnlyList<DetectedBox>, int, int> done);
    }

    /// <summary>Optional: what a detector can say about its own speed, for the live view's speed label
    /// and for measuring on the phone. A detector need not offer it.</summary>
    public interface IToolDetectorTimings
    {
        /// <summary>The side of the detector's square input, in pixels (640, 416, ...).</summary>
        int InputSide { get; }

        /// <summary>Of <see cref="IToolDetector.LastMs"/>, the part that held up the main thread
        /// (drawing the input and scheduling the model); the rest is the GPU working and the result coming back.</summary>
        float MainThreadMs { get; }
    }

    /// <summary>The stand-in when no detector can run: the live mode says why and stays off.</summary>
    public sealed class NullToolDetector : IToolDetector
    {
        public NullToolDetector(string why) => Unavailable = why;

        public bool IsAvailable => false;
        public string Unavailable { get; }
        public bool Busy => false;
        public float LastMs => 0;
        public bool IsReady => false;
        public void Prepare(bool urgent = false) { }

        public void Detect(WebCamTexture camera, Action<IReadOnlyList<DetectedBox>, int, int> done) { }

        public void Dispose() { }
    }
}
