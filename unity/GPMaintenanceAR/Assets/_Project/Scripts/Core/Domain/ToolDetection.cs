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

        /// <summary>The same box moved by (dx, dy).</summary>
        public DetectedBox Shifted(float dx, float dy) => new DetectedBox(X1 + dx, Y1 + dy, X2 + dx, Y2 + dy, Score, ClassId);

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

        /// <summary>
        /// The centre square of the upright frame, which is all the live preview shows: its side and
        /// where it starts in the frame. Giving the detector only this square, instead of the whole
        /// frame with grey bars, puts more of its input on the tool: a 1080 × 1920 frame letterboxed
        /// into 640 is seen at 1/3 scale, its centre square in 416 at 0.385, with 2.4 times fewer pixels.
        /// </summary>
        public static (int side, int offsetX, int offsetY) CentreSquare(int width, int height)
        {
            if (width <= 0 || height <= 0) throw new ArgumentException("The frame has no size.");
            var side = Math.Min(width, height);
            return (side, (width - side) / 2, (height - side) / 2);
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

        /// <summary>
        /// The part of the upright frame to send for the damage check: the tool's box with a margin
        /// around it (a share of the box's longer side), kept inside the frame, and shrunk so its
        /// longer side is at most maxSide. A smaller picture is fewer image tokens for the workshop
        /// PC's model, which is most of that check's time. The whole frame when the box is empty.
        /// </summary>
        public static FrameCrop CropAround(DetectedBox box, int frameWidth, int frameHeight, float margin = 0.15f, int maxSide = 1024)
        {
            if (frameWidth <= 0 || frameHeight <= 0) throw new ArgumentException("The frame has no size.");
            if (box.Area <= 0) return WholeFrame(frameWidth, frameHeight, maxSide);
            var pad = Math.Max(0, margin) * Math.Max(box.Width, box.Height);
            var x1 = (int)Math.Floor(Clamp(box.X1 - pad, frameWidth));
            var y1 = (int)Math.Floor(Clamp(box.Y1 - pad, frameHeight));
            var x2 = (int)Math.Ceiling(Clamp(box.X2 + pad, frameWidth));
            var y2 = (int)Math.Ceiling(Clamp(box.Y2 + pad, frameHeight));
            if (x2 - x1 < 2 || y2 - y1 < 2) return WholeFrame(frameWidth, frameHeight, maxSide);
            return new FrameCrop(x1, y1, x2 - x1, y2 - y1, maxSide);
        }

        /// <summary>The whole upright frame, shrunk so its longer side is at most maxSide.</summary>
        public static FrameCrop WholeFrame(int frameWidth, int frameHeight, int maxSide)
        {
            if (frameWidth <= 0 || frameHeight <= 0) throw new ArgumentException("The frame has no size.");
            return new FrameCrop(0, 0, frameWidth, frameHeight, maxSide);
        }

        private static float Clamp(float value, int max) => Math.Max(0, Math.Min(max, value));
    }

    /// <summary>A rectangle of the upright camera frame (pixels, top-left origin) and the size it is
    /// sent at. Never enlarged: Scale is at most 1.</summary>
    public readonly struct FrameCrop
    {
        public FrameCrop(int x, int y, int width, int height, int maxSide)
        {
            X = x;
            Y = y;
            Width = width;
            Height = height;
            Scale = Math.Min(1f, (float)Math.Max(1, maxSide) / Math.Max(width, height));
            OutWidth = Math.Max(1, (int)Math.Round(width * Scale));
            OutHeight = Math.Max(1, (int)Math.Round(height * Scale));
        }

        public int X { get; }
        public int Y { get; }
        public int Width { get; }
        public int Height { get; }
        public float Scale { get; }
        public int OutWidth { get; }
        public int OutHeight { get; }
    }

    /// <summary>
    /// How often the live view runs the detector. Flat out while a tool is being lined up, because
    /// that is when the box has to follow the hand; slower when there is nothing to follow (no tool
    /// for a while, or the photo is already sent), so the phone's GPU rests and stays cool over a
    /// long session.
    /// </summary>
    public static class LiveCadence
    {
        /// <summary>The slow rate: 10 detections a second.</summary>
        public const float IdleGap = 0.1f;

        /// <summary>Seconds without a tool before the detector slows down.</summary>
        public const float IdleAfter = 2f;

        /// <summary>The least time between two detections, in seconds; 0 means every camera frame.</summary>
        public static float Gap(LiveCheckState state, float secondsSinceTool)
        {
            if (state == LiveCheckState.Sent) return IdleGap;
            if (state == LiveCheckState.NoTool && secondsSinceTool >= IdleAfter) return IdleGap;
            return 0f;
        }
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

        /// <summary>The most the box centre may move while holding still, as a share of the preview side.</summary>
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
            // Measured from where the box was when it became steady, not from the last frame, so a slow
            // drift (a little each frame) still counts as moving.
            var moved = _lastCenter.HasValue
                && Math.Sqrt(Math.Pow(center.Item1 - _lastCenter.Value.x, 2) + Math.Pow(center.Item2 - _lastCenter.Value.y, 2)) > MaxMove;
            if (moved || !_steadySince.HasValue || !_lastCenter.HasValue)
            {
                _steadySince = now;
                _lastCenter = center;
            }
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
