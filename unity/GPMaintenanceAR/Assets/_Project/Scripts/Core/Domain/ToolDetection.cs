using System;
using System.Collections.Generic;

namespace GP.Core.Domain
{
    /// <summary>One box the tool detector found. Coordinates are pixels of the upright camera frame
    /// (or 0..1 of the preview after <see cref="ToolDetection.ToSquareView"/>), top-left origin.</summary>
    public readonly struct DetectedBox
    {
        public DetectedBox(float x1, float y1, float x2, float y2, float score, int classId)
        {
            X1 = Math.Min(x1, x2);
            Y1 = Math.Min(y1, y2);
            X2 = Math.Max(x1, x2);
            Y2 = Math.Max(y1, y2);
            Score = score;
            ClassId = classId;
        }

        public float X1 { get; }
        public float Y1 { get; }
        public float X2 { get; }
        public float Y2 { get; }
        public float Score { get; }
        public int ClassId { get; }
        public float Width => X2 - X1;
        public float Height => Y2 - Y1;
        public float Area => Math.Max(0, Width) * Math.Max(0, Height);
        public float CenterX => (X1 + X2) / 2;
        public float CenterY => (Y1 + Y2) / 2;

        public float IoU(DetectedBox other)
        {
            var w = Math.Min(X2, other.X2) - Math.Max(X1, other.X1);
            var h = Math.Min(Y2, other.Y2) - Math.Max(Y1, other.Y1);
            if (w <= 0 || h <= 0) return 0;
            var inter = w * h;
            return inter / (Area + other.Area - inter);
        }

        /// <summary>"Drill 94%": the label drawn on the live view.</summary>
        public string Caption(string name) => $"{name} {Math.Round(Score * 100)}%";
    }

    /// <summary>
    /// The arithmetic of the live camera check (the drill detector on the phone): where the camera
    /// frame sits in the detector's square input, how to read the detector's output, and where a box
    /// lands on the square preview. Pure, so it is unit tested without Unity.
    /// </summary>
    public static class ToolDetection
    {
        /// <summary>The detector's input side: YOLO trained at 640 px.</summary>
        public const int InputSize = 640;

        /// <summary>Boxes below this are not shown. The detector notes found 0.25 right for unseen places.</summary>
        public const float ShowScore = 0.25f;

        /// <summary>Overlapping boxes above this IoU are the same tool (only for outputs without built-in NMS).</summary>
        public const float SameBox = 0.45f;

        /// <summary>How a frame of width × height is shrunk and centred in the square input (letterbox).</summary>
        public static (float scale, float padX, float padY) LetterBox(int width, int height, int size = InputSize)
        {
            if (width <= 0 || height <= 0) throw new ArgumentException("The frame has no size.");
            var scale = (float)size / Math.Max(width, height);
            return (scale, (size - width * scale) / 2, (size - height * scale) / 2);
        }

        /// <summary>The upright frame's size: the camera's turned by 90 or 270 degrees swaps the sides.</summary>
        public static (int width, int height) Upright(int cameraWidth, int cameraHeight, int rotation)
        {
            var angle = ((rotation % 360) + 360) % 360;
            return angle == 90 || angle == 270 ? (cameraHeight, cameraWidth) : (cameraWidth, cameraHeight);
        }

        /// <summary>
        /// Reads the detector's output into boxes in upright-frame pixels, best first. Two layouts:
        /// [1, N, 6] = x1, y1, x2, y2, score, class (YOLO26's end-to-end export, already without
        /// duplicates) and [1, 4 + classes, anchors] = cx, cy, w, h, class scores (older exports,
        /// duplicates removed here).
        /// </summary>
        public static List<DetectedBox> Decode(float[] data, int[] shape, int frameWidth, int frameHeight, float minScore = ShowScore, int size = InputSize)
        {
            if (data == null || shape == null || shape.Length != 3) throw new ArgumentException("Expected a 3-dimensional output.");
            var (scale, padX, padY) = LetterBox(frameWidth, frameHeight, size);
            DetectedBox ToFrame(float x1, float y1, float x2, float y2, float score, int cls) => new DetectedBox(
                Clamp((x1 - padX) / scale, frameWidth), Clamp((y1 - padY) / scale, frameHeight),
                Clamp((x2 - padX) / scale, frameWidth), Clamp((y2 - padY) / scale, frameHeight), score, cls);

            var boxes = new List<DetectedBox>();
            if (shape[2] == 6)
            {
                var n = shape[1];
                if (data.Length < n * 6) throw new ArgumentException("The output is shorter than its shape.");
                for (var i = 0; i < n; i++)
                {
                    var o = i * 6;
                    var score = data[o + 4];
                    if (score < minScore) continue;
                    var box = ToFrame(data[o], data[o + 1], data[o + 2], data[o + 3], score, (int)Math.Round(data[o + 5]));
                    if (box.Area > 0) boxes.Add(box);
                }
                boxes.Sort((a, b) => b.Score.CompareTo(a.Score));
                return boxes;
            }

            var rows = shape[1];
            var anchors = shape[2];
            if (rows < 5) throw new ArgumentException("Unknown output layout.");
            if (data.Length < rows * anchors) throw new ArgumentException("The output is shorter than its shape.");
            for (var a = 0; a < anchors; a++)
            {
                var best = 0f;
                var cls = 0;
                for (var c = 4; c < rows; c++)
                {
                    var s = data[c * anchors + a];
                    if (s > best)
                    {
                        best = s;
                        cls = c - 4;
                    }
                }
                if (best < minScore) continue;
                float cx = data[a], cy = data[anchors + a], w = data[2 * anchors + a], h = data[3 * anchors + a];
                var box = ToFrame(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, best, cls);
                if (box.Area > 0) boxes.Add(box);
            }
            return WithoutDuplicates(boxes, SameBox);
        }

        /// <summary>Non-maximum suppression: the best box of each overlapping group, best first.</summary>
        public static List<DetectedBox> WithoutDuplicates(List<DetectedBox> boxes, float sameBox)
        {
            var sorted = new List<DetectedBox>(boxes);
            sorted.Sort((a, b) => b.Score.CompareTo(a.Score));
            var kept = new List<DetectedBox>();
            foreach (var box in sorted)
            {
                var duplicate = false;
                foreach (var k in kept)
                {
                    if (k.ClassId == box.ClassId && k.IoU(box) > sameBox)
                    {
                        duplicate = true;
                        break;
                    }
                }
                if (!duplicate) kept.Add(box);
            }
            return kept;
        }

        /// <summary>
        /// Where a box of the upright frame appears on the square preview, which shows the centre
        /// square of the frame (ScaleAndCrop), in 0..1 of the preview's side. Parts outside the square
        /// are cut off; null when nothing of the box is visible.
        /// </summary>
        public static DetectedBox? ToSquareView(DetectedBox box, int frameWidth, int frameHeight)
        {
            var side = (float)Math.Min(frameWidth, frameHeight);
            var offX = (frameWidth - side) / 2;
            var offY = (frameHeight - side) / 2;
            var x1 = Math.Max(0, (box.X1 - offX) / side);
            var y1 = Math.Max(0, (box.Y1 - offY) / side);
            var x2 = Math.Min(1, (box.X2 - offX) / side);
            var y2 = Math.Min(1, (box.Y2 - offY) / side);
            if (x2 <= x1 || y2 <= y1) return null;
            return new DetectedBox(x1, y1, x2, y2, box.Score, box.ClassId);
        }

        /// <summary>Whether the whole tool is inside the preview, not cut at an edge. The damage check
        /// only judges a tool it can see whole.</summary>
        public static bool WholeInView(DetectedBox frameBox, int frameWidth, int frameHeight, float margin = 0.02f)
        {
            var side = (float)Math.Min(frameWidth, frameHeight);
            var offX = (frameWidth - side) / 2;
            var offY = (frameHeight - side) / 2;
            var m = margin * side;
            return frameBox.X1 >= offX + m && frameBox.Y1 >= offY + m && frameBox.X2 <= offX + side - m && frameBox.Y2 <= offY + side - m;
        }

        private static float Clamp(float value, int max) => Math.Max(0, Math.Min(max, value));
    }

    /// <summary>What the live view tells the person about the tool in front of the camera.</summary>
    public enum LiveCheckState
    {
        /// <summary>No tool seen.</summary>
        NoTool,
        /// <summary>A tool is seen but cut off at an edge.</summary>
        MoveBack,
        /// <summary>The whole tool is seen; keep still.</summary>
        HoldStill,
        /// <summary>Steady long enough: send a photo now.</summary>
        Ready,
        /// <summary>A photo was sent for this tool; a new one is sent only after the tool leaves the view.</summary>
        Sent,
    }

    /// <summary>
    /// Decides when the live view sends one photo for the damage check: the whole tool in view, with a
    /// box that barely moves, for <see cref="SteadySeconds"/>. After a send it waits until the tool has
    /// been out of view for <see cref="GoneSeconds"/>, so one tool held in front of the camera makes one
    /// check, not a stream of them for the technician to review.
    /// </summary>
    public sealed class LiveCheckGate
    {
        public float SteadySeconds { get; set; } = 1.2f;
        public float GoneSeconds { get; set; } = 1.5f;

        /// <summary>The most the box centre may move between frames, as a share of the preview side.</summary>
        public float MaxMove { get; set; } = 0.05f;

        /// <summary>The lowest score that counts as the tool (the boxes shown may be lower).</summary>
        public float MinScore { get; set; } = 0.5f;

        private float? _steadySince;
        private float? _goneSince;
        private (float x, float y)? _lastCenter;
        private bool _sent;

        public LiveCheckState State { get; private set; } = LiveCheckState.NoTool;

        /// <summary>One detector result. best: the best box in upright-frame pixels, or null. now: seconds.</summary>
        public LiveCheckState Update(DetectedBox? best, int frameWidth, int frameHeight, float now)
        {
            var seen = best.HasValue && best.Value.Score >= MinScore;
            if (!seen)
            {
                _steadySince = null;
                _lastCenter = null;
                _goneSince ??= now;
                if (_sent && now - _goneSince.Value >= GoneSeconds) _sent = false;
                return State = _sent ? LiveCheckState.Sent : LiveCheckState.NoTool;
            }
            _goneSince = null;
            if (_sent) return State = LiveCheckState.Sent;

            var box = best.Value;
            if (!ToolDetection.WholeInView(box, frameWidth, frameHeight))
            {
                _steadySince = null;
                _lastCenter = null;
                return State = LiveCheckState.MoveBack;
            }
            var side = (float)Math.Min(frameWidth, frameHeight);
            var center = (box.CenterX / side, box.CenterY / side);
            var moved = _lastCenter.HasValue
                && Math.Sqrt(Math.Pow(center.Item1 - _lastCenter.Value.x, 2) + Math.Pow(center.Item2 - _lastCenter.Value.y, 2)) > MaxMove;
            _lastCenter = center;
            if (moved || !_steadySince.HasValue) _steadySince = now;
            return State = now - _steadySince.Value >= SteadySeconds ? LiveCheckState.Ready : LiveCheckState.HoldStill;
        }

        /// <summary>Call once the photo is on its way.</summary>
        public void MarkSent()
        {
            _sent = true;
            _steadySince = null;
            State = LiveCheckState.Sent;
        }

        /// <summary>"Check again": allow a new photo for the tool in view.</summary>
        public void Reset()
        {
            _sent = false;
            _steadySince = null;
            _goneSince = null;
            _lastCenter = null;
            State = LiveCheckState.NoTool;
        }

        public static string Hint(LiveCheckState state) => state switch
        {
            LiveCheckState.NoTool => "Point the camera at the tool.",
            LiveCheckState.MoveBack => "Move back so the whole tool is in view.",
            LiveCheckState.HoldStill => "Hold still...",
            LiveCheckState.Ready => "Checking...",
            _ => "Checked. Show another tool, or tap Check again.",
        };
    }
}
