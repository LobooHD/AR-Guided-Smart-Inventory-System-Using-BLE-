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
        /// Starts one detection on the camera's current frame. done gets the boxes in upright-frame
        /// pixels, best first, and the upright frame's width and height. Called on the main thread;
        /// does nothing while <see cref="Busy"/>.
        /// </summary>
        void Detect(WebCamTexture camera, Action<IReadOnlyList<DetectedBox>, int, int> done);
    }

    /// <summary>The stand-in when no detector can run: the live mode says why and stays off.</summary>
    public sealed class NullToolDetector : IToolDetector
    {
        public NullToolDetector(string why) => Unavailable = why;

        public bool IsAvailable => false;
        public string Unavailable { get; }
        public bool Busy => false;
        public float LastMs => 0;

        public void Detect(WebCamTexture camera, Action<IReadOnlyList<DetectedBox>, int, int> done) { }

        public void Dispose() { }
    }
}
