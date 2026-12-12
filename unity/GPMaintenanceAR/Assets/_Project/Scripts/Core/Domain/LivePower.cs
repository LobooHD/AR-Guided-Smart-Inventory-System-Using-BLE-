using System;
using System.Collections.Generic;

namespace GP.Core.Domain
{
    /// <summary>
    /// How hard the live view may work, from what the phone says about its heat and from how long
    /// nothing has happened. Pure rules; the screen reads the phone and does what they say.
    /// </summary>
    public static class LivePowerPolicy
    {
        /// <summary>Android's PowerManager thermal status numbers (THERMAL_STATUS_*). -1: not known.</summary>
        public const int ThermalUnknown = -1, ThermalNone = 0, ThermalLight = 1, ThermalModerate = 2,
            ThermalSevere = 3, ThermalCritical = 4;

        /// <summary>Warm (status light, or headroom this close to throttling): 10 detections a second at most.</summary>
        public const float WarmGap = 0.1f;
        public const float WarmHeadroom = 0.85f;

        /// <summary>Hot (status moderate, or headroom at the throttling line): 5 a second at most.</summary>
        public const float HotGap = 0.2f;
        public const float HotHeadroom = 1f;

        /// <summary>Throttling hard (status severe or worse): 2 a second, enough to follow the tool slowly.</summary>
        public const float SevereGap = 0.5f;

        /// <summary>No tool for this long: 2 detections a second, enough to notice one coming in.</summary>
        public const float DeepIdleAfter = 20f;
        public const float DeepIdleGap = 0.5f;

        /// <summary>
        /// The least time between two detections, in seconds: <see cref="LiveCadence.Gap"/>, slowed
        /// further when nothing has been seen for a long time or when the phone is getting hot.
        /// headroom: PowerManager.getThermalHeadroom (1 = throttling starts); NaN or negative when unknown.
        /// </summary>
        public static float Gap(LiveCheckState state, float secondsSinceTool, int thermalStatus, float headroom)
        {
            var gap = LiveCadence.Gap(state, secondsSinceTool);
            if (state == LiveCheckState.NoTool && secondsSinceTool >= DeepIdleAfter) gap = Math.Max(gap, DeepIdleGap);
            return Math.Max(gap, HeatGap(thermalStatus, headroom));
        }

        /// <summary>The least gap the phone's heat allows; 0 when it is cool or says nothing.</summary>
        public static float HeatGap(int thermalStatus, float headroom)
        {
            var known = !float.IsNaN(headroom) && headroom >= 0;
            if (thermalStatus >= ThermalSevere) return SevereGap;
            if (thermalStatus >= ThermalModerate || (known && headroom >= HotHeadroom)) return HotGap;
            if (thermalStatus >= ThermalLight || (known && headroom >= WarmHeadroom)) return WarmGap;
            return 0f;
        }
    }

    /// <summary>
    /// Notices a live view left running with nothing going on (the phone put down on the bench): after
    /// <see cref="PauseAfter"/> seconds in which the view's state never changed and nobody touched the
    /// screen, the camera should stop until the person taps. The camera is the dearest part to keep on.
    /// </summary>
    public sealed class LiveIdle
    {
        public float PauseAfter { get; set; } = 90f;

        private LiveCheckState? _state;
        private float _since = -1;

        /// <summary>The view's state after a detector result. A change counts as something going on.</summary>
        public void Update(LiveCheckState state, float now)
        {
            if (_state.HasValue && _state.Value == state && _since >= 0) return;
            _state = state;
            _since = now;
        }

        /// <summary>The person touched the screen, or the view (re)started.</summary>
        public void Touch(float now) => _since = now;

        /// <summary>True once nothing has happened for long enough. Never while a check is on its way
        /// (HoldStill, Ready), and never before the first Touch or Update.</summary>
        public bool ShouldPause(float now)
        {
            if (_since < 0 || PauseAfter <= 0) return false;
            if (_state == LiveCheckState.HoldStill || _state == LiveCheckState.Ready) return false;
            return now - _since >= PauseAfter;
        }

        public void Reset()
        {
            _state = null;
            _since = -1;
        }
    }

    /// <summary>
    /// How many of the model's layers the warm-up may start in one frame. The first run of each kind
    /// of layer builds a GPU program, which happens on the render thread, where a stopwatch on the
    /// main thread can't see it; what does show is the frame that follows taking too long. So: start
    /// few, add while frames stay on time, halve when one runs late.
    /// </summary>
    public sealed class WarmUpPacer
    {
        public int MinLayers { get; set; } = 1;
        public int MaxLayers { get; set; } = 24;

        /// <summary>When the person is waiting for Live to start: never fewer than this a frame.</summary>
        public int UrgentMinLayers { get; set; } = 8;
        public int UrgentMaxLayers { get; set; } = 64;

        /// <summary>A frame this many times longer than it should be counts as late.</summary>
        public float LateFactor { get; set; } = 1.5f;

        public int Layers { get; private set; } = 4;

        /// <summary>
        /// The number of layers to start this frame. lastFrameSeconds: how long the frame before took;
        /// targetFrameSeconds: how long a frame should take (1/30 at 30 a second).
        /// </summary>
        public int Next(float lastFrameSeconds, float targetFrameSeconds, bool urgent = false)
        {
            var late = targetFrameSeconds > 0 && lastFrameSeconds > targetFrameSeconds * LateFactor;
            Layers = late ? Layers / 2 : Layers + Math.Max(1, Layers / 4);
            int min = urgent ? UrgentMinLayers : MinLayers, max = urgent ? UrgentMaxLayers : MaxLayers;
            Layers = Math.Max(min, Math.Min(max, Layers));
            return Layers;
        }
    }

    /// <summary>
    /// How smooth the screen was over the last few seconds, for the phone's log: the median, 95th
    /// percentile and longest frame, and how many frames ran late enough to see (a stutter).
    /// </summary>
    public sealed class FrameStats
    {
        /// <summary>A frame longer than this many milliseconds is a stutter the eye can see at 30 a second.</summary>
        public float SlowMs { get; set; } = 50f;

        private readonly List<float> _ms = new List<float>();

        public int Count => _ms.Count;

        public void Add(float frameSeconds)
        {
            if (frameSeconds > 0) _ms.Add(frameSeconds * 1000f);
        }

        /// <summary>", frames p50 33 p95 35 max 48 ms, 0 slow", then starts again. Empty when no frame was added.</summary>
        public string Summary()
        {
            if (_ms.Count == 0) return string.Empty;
            _ms.Sort();
            var p50 = _ms[_ms.Count / 2];
            var p95 = _ms[Math.Min(_ms.Count - 1, (int)Math.Ceiling(_ms.Count * 0.95) - 1)];
            var max = _ms[_ms.Count - 1];
            var slow = 0;
            foreach (var ms in _ms)
                if (ms > SlowMs) slow++;
            _ms.Clear();
            return FormattableString.Invariant($", frames p50 {p50:0} p95 {p95:0} max {max:0} ms, {slow} slow");
        }
    }
}
