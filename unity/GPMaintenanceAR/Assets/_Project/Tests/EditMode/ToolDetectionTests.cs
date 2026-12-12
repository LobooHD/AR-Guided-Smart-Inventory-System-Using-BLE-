using System.Collections.Generic;
using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class ToolDetectionTests
    {
        [Test]
        public void LetterBoxCentresALandscapeFrame()
        {
            var (scale, padX, padY) = ToolDetection.LetterBox(1920, 1080);
            Assert.AreEqual(640f / 1920, scale, 1e-6);
            Assert.AreEqual(0f, padX, 1e-4);
            Assert.AreEqual((640 - 1080 * scale) / 2, padY, 1e-4);
        }

        [Test]
        public void UprightSwapsSidesForAQuarterTurn()
        {
            Assert.AreEqual((1080, 1920), ToolDetection.Upright(1920, 1080, 90));
            Assert.AreEqual((1080, 1920), ToolDetection.Upright(1920, 1080, -90));
            Assert.AreEqual((1920, 1080), ToolDetection.Upright(1920, 1080, 180));
        }

        [Test]
        public void DecodesTheEndToEndLayoutIntoFramePixels()
        {
            // Portrait frame 1080 x 1920: scale 1/3, padX (640 - 360) / 2 = 140, padY 0.
            var data = new float[]
            {
                140 + 30, 60, 140 + 90, 300, 0.94f, 0,   // a drill
                150, 10, 160, 20, 0.10f, 0,              // too weak
                0, 0, 0, 0, 0f, 0,                       // padding rows of the fixed-size output
            };
            var boxes = ToolDetection.Decode(data, new[] { 1, 3, 6 }, 1080, 1920);
            Assert.AreEqual(1, boxes.Count);
            Assert.AreEqual(90, boxes[0].X1, 1e-3);
            Assert.AreEqual(180, boxes[0].Y1, 1e-3);
            Assert.AreEqual(270, boxes[0].X2, 1e-3);
            Assert.AreEqual(900, boxes[0].Y2, 1e-3);
            Assert.AreEqual(0.94f, boxes[0].Score, 1e-6);
            Assert.AreEqual("Drill 94%", boxes[0].Caption("Drill"));
        }

        [Test]
        public void DecodesTheAnchorLayoutAndDropsDuplicates()
        {
            // [1, 5, 3]: rows cx, cy, w, h, score; three anchors, two on the same drill.
            var data = new float[]
            {
                320, 322, 100,   // cx
                320, 320, 100,   // cy
                200, 200, 20,    // w
                100, 100, 20,    // h
                0.9f, 0.8f, 0.3f // score
            };
            var boxes = ToolDetection.Decode(data, new[] { 1, 5, 3 }, 640, 640);
            Assert.AreEqual(2, boxes.Count);
            Assert.AreEqual(0.9f, boxes[0].Score, 1e-6);
            Assert.AreEqual(0.3f, boxes[1].Score, 1e-6);
        }

        [Test]
        public void DecodesTheRealDrillModelOutput()
        {
            // The drill model's own layout: [1, 5, 8400], rows cx, cy, w, h, score. One strong anchor
            // in the middle of the 640 input, one weak one elsewhere.
            const int anchors = 8400;
            var data = new float[5 * anchors];
            void Set(int a, float cx, float cy, float w, float h, float score)
            {
                data[a] = cx; data[anchors + a] = cy; data[2 * anchors + a] = w; data[3 * anchors + a] = h; data[4 * anchors + a] = score;
            }
            Set(1234, 320, 320, 100, 50, 0.94f);
            Set(5000, 100, 300, 20, 20, 0.1f);
            var boxes = ToolDetection.Decode(data, new[] { 1, 5, anchors }, 1920, 1080);
            Assert.AreEqual(1, boxes.Count);
            Assert.AreEqual(960, boxes[0].CenterX, 0.5f);
            Assert.AreEqual(540, boxes[0].CenterY, 0.5f);
            Assert.AreEqual(300, boxes[0].Width, 0.5f);
            Assert.AreEqual(0.94f, boxes[0].Score, 1e-6f);
        }

        [Test]
        public void RefusesAnOutputItCannotRead()
        {
            Assert.Throws<System.ArgumentException>(() => ToolDetection.Decode(new float[4], new[] { 1, 4 }, 640, 640));
            Assert.Throws<System.ArgumentException>(() => ToolDetection.Decode(new float[6], new[] { 1, 2, 6 }, 640, 640));
        }

        [Test]
        public void MapsAFrameBoxOntoTheSquarePreview()
        {
            // Portrait 1080 x 1920: the preview shows y 420..1500.
            var box = new DetectedBox(108, 528, 540, 960, 0.9f, 0);
            var view = ToolDetection.ToSquareView(box, 1080, 1920).Value;
            Assert.AreEqual(0.1f, view.X1, 1e-4);
            Assert.AreEqual(0.1f, view.Y1, 1e-4);
            Assert.AreEqual(0.5f, view.X2, 1e-4);
            Assert.AreEqual(0.5f, view.Y2, 1e-4);
            Assert.IsNull(ToolDetection.ToSquareView(new DetectedBox(0, 0, 100, 100, 0.9f, 0), 1080, 1920));
        }

        [Test]
        public void KnowsWhenTheWholeToolIsInView()
        {
            Assert.IsTrue(ToolDetection.WholeInView(new DetectedBox(100, 500, 900, 1400, 0.9f, 0), 1080, 1920));
            Assert.IsFalse(ToolDetection.WholeInView(new DetectedBox(100, 400, 900, 1400, 0.9f, 0), 1080, 1920));
            Assert.IsFalse(ToolDetection.WholeInView(new DetectedBox(0, 500, 900, 1400, 0.9f, 0), 1080, 1920));
        }

        [Test]
        public void IoUOfTheSameBoxIsOneAndOfSeparateBoxesZero()
        {
            var a = new DetectedBox(0, 0, 10, 10, 1, 0);
            Assert.AreEqual(1f, a.IoU(a), 1e-6);
            Assert.AreEqual(0f, a.IoU(new DetectedBox(20, 20, 30, 30, 1, 0)), 1e-6);
            Assert.AreEqual(25f / 175f, a.IoU(new DetectedBox(5, 5, 15, 15, 1, 0)), 1e-6);
        }
    }

    public class LiveCheckGateTests
    {
        private static readonly DetectedBox Whole = new DetectedBox(200, 600, 800, 1300, 0.9f, 0);

        [Test]
        public void SendsOnceTheWholeToolHasBeenSteady()
        {
            var gate = new LiveCheckGate();
            Assert.AreEqual(LiveCheckState.HoldStill, gate.Update(Whole, 1080, 1920, 0f));
            Assert.AreEqual(LiveCheckState.HoldStill, gate.Update(Whole, 1080, 1920, 1.0f));
            Assert.AreEqual(LiveCheckState.Ready, gate.Update(Whole, 1080, 1920, 1.3f));
        }

        [Test]
        public void StartsOverWhenTheToolMovesOrIsCutOff()
        {
            var gate = new LiveCheckGate();
            gate.Update(Whole, 1080, 1920, 0f);
            var moved = new DetectedBox(400, 600, 1000, 1300, 0.9f, 0);
            Assert.AreEqual(LiveCheckState.HoldStill, gate.Update(moved, 1080, 1920, 1.3f));
            Assert.AreEqual(LiveCheckState.HoldStill, gate.Update(moved, 1080, 1920, 2.0f));
            Assert.AreEqual(LiveCheckState.Ready, gate.Update(moved, 1080, 1920, 2.6f));
            Assert.AreEqual(LiveCheckState.MoveBack, gate.Update(new DetectedBox(0, 600, 800, 1300, 0.9f, 0), 1080, 1920, 3f));
        }

        [Test]
        public void ASlowDriftIsNotHoldingStill()
        {
            // 2% of the preview a frame is under the per-frame limit, but 20% over the second is not still.
            var gate = new LiveCheckGate();
            var state = LiveCheckState.NoTool;
            for (var i = 0; i <= 12; i++)
            {
                var x = 200 + 22 * i;
                state = gate.Update(new DetectedBox(x, 600, x + 600, 1300, 0.9f, 0), 1080, 1920, i * 0.1f);
                Assert.AreNotEqual(LiveCheckState.Ready, state, $"frame {i}");
            }
        }

        [Test]
        public void IgnoresWeakBoxes()
        {
            var gate = new LiveCheckGate();
            Assert.AreEqual(LiveCheckState.NoTool, gate.Update(new DetectedBox(200, 600, 800, 1300, 0.3f, 0), 1080, 1920, 0f));
            Assert.AreEqual(LiveCheckState.NoTool, gate.Update(null, 1080, 1920, 1f));
        }

        [Test]
        public void SendsOnePhotoPerToolUntilItLeavesTheView()
        {
            var gate = new LiveCheckGate();
            gate.Update(Whole, 1080, 1920, 0f);
            Assert.AreEqual(LiveCheckState.Ready, gate.Update(Whole, 1080, 1920, 1.5f));
            gate.MarkSent();
            Assert.AreEqual(LiveCheckState.Sent, gate.Update(Whole, 1080, 1920, 5f));
            Assert.AreEqual(LiveCheckState.Sent, gate.Update(null, 1080, 1920, 6f));
            Assert.AreEqual(LiveCheckState.Sent, gate.Update(null, 1080, 1920, 7f));
            Assert.AreEqual(LiveCheckState.NoTool, gate.Update(null, 1080, 1920, 7.6f));
            Assert.AreEqual(LiveCheckState.HoldStill, gate.Update(Whole, 1080, 1920, 8f));
        }

        [Test]
        public void CheckAgainAllowsANewPhoto()
        {
            var gate = new LiveCheckGate();
            gate.MarkSent();
            gate.Reset();
            Assert.AreEqual(LiveCheckState.HoldStill, gate.Update(Whole, 1080, 1920, 0f));
        }

        [Test]
        public void CropsTheToolWithAMarginAndNeverEnlarges()
        {
            // A 400 x 600 box in a 1080 x 1920 frame; margin 0.15 of the longer side = 90 px each way.
            var crop = ToolDetection.CropAround(new DetectedBox(300, 500, 700, 1100, 0.9f, 0), 1080, 1920, 0.15f, 1024);
            Assert.AreEqual((210, 410, 580, 780), (crop.X, crop.Y, crop.Width, crop.Height));
            Assert.AreEqual(1f, crop.Scale, 1e-6);
            Assert.AreEqual((580, 780), (crop.OutWidth, crop.OutHeight));
        }

        [Test]
        public void CropStaysInsideTheFrameAndShrinksToTheLimit()
        {
            var crop = ToolDetection.CropAround(new DetectedBox(10, 20, 1070, 1900, 0.9f, 0), 1080, 1920, 0.15f, 1024);
            Assert.AreEqual((0, 0, 1080, 1920), (crop.X, crop.Y, crop.Width, crop.Height));
            Assert.AreEqual(1024f / 1920, crop.Scale, 1e-6);
            Assert.AreEqual((576, 1024), (crop.OutWidth, crop.OutHeight));
        }

        [Test]
        public void AnEmptyBoxSendsTheWholeFrame()
        {
            var crop = ToolDetection.CropAround(new DetectedBox(5, 5, 5, 5, 0.9f, 0), 1920, 1080, 0.15f, 1600);
            Assert.AreEqual((0, 0, 1920, 1080), (crop.X, crop.Y, crop.Width, crop.Height));
            Assert.AreEqual((1600, 900), (crop.OutWidth, crop.OutHeight));
            Assert.Throws<System.ArgumentException>(() => ToolDetection.WholeFrame(0, 1080, 1600));
        }

        [Test]
        public void DecodesASmallerInputSize()
        {
            // A model exported at 416: portrait 1080 x 1920 gives scale 416 / 1920, padX (416 - 234) / 2 = 91.
            var data = new float[] { 91 + 23.4f, 41.6f, 91 + 117f, 208f, 0.9f, 0 };
            var boxes = ToolDetection.Decode(data, new[] { 1, 1, 6 }, 1080, 1920, ToolDetection.ShowScore, 416);
            Assert.AreEqual(1, boxes.Count);
            Assert.AreEqual(108, boxes[0].X1, 0.05);
            Assert.AreEqual(192, boxes[0].Y1, 0.05);
            Assert.AreEqual(540, boxes[0].X2, 0.05);
            Assert.AreEqual(960, boxes[0].Y2, 0.05);
        }

        [Test]
        public void TheCentreSquareIsWhatThePreviewShows()
        {
            Assert.AreEqual((1080, 0, 420), ToolDetection.CentreSquare(1080, 1920));
            Assert.AreEqual((1080, 420, 0), ToolDetection.CentreSquare(1920, 1080));
            // A box found in the square (416 input, scale 416 / 1080) lands in the same place of the frame
            // and of the preview as before.
            var data = new float[] { 104, 104, 312, 208, 0.9f, 0 };
            var inSquare = ToolDetection.Decode(data, new[] { 1, 1, 6 }, 1080, 1080, ToolDetection.ShowScore, 416)[0];
            var inFrame = inSquare.Shifted(0, 420);
            Assert.AreEqual(270, inFrame.X1, 0.01);
            Assert.AreEqual(690, inFrame.Y1, 0.01);
            Assert.AreEqual(810, inFrame.X2, 0.01);
            Assert.AreEqual(960, inFrame.Y2, 0.01);
            var view = ToolDetection.ToSquareView(inFrame, 1080, 1920).Value;
            Assert.AreEqual(0.25, view.X1, 1e-4);
            Assert.AreEqual(0.25, view.Y1, 1e-4);
            Assert.IsTrue(ToolDetection.WholeInView(inFrame, 1080, 1920));
        }

        [Test]
        public void TheDetectorRestsWhenThereIsNothingToFollow()
        {
            Assert.AreEqual(LiveCadence.ActiveGap, LiveCadence.Gap(LiveCheckState.HoldStill, 0f));
            Assert.AreEqual(LiveCadence.ActiveGap, LiveCadence.Gap(LiveCheckState.MoveBack, 0f));
            Assert.AreEqual(LiveCadence.ActiveGap, LiveCadence.Gap(LiveCheckState.NoTool, 1.9f));
            Assert.AreEqual(LiveCadence.IdleGap, LiveCadence.Gap(LiveCheckState.NoTool, 2f));
            Assert.AreEqual(LiveCadence.SentGap, LiveCadence.Gap(LiveCheckState.Sent, 0f));
            // Never flat out: at most 15 a second, which saves the battery.
            Assert.GreaterOrEqual(LiveCadence.Gap(LiveCheckState.Ready, 0f), 1f / 15f - 1e-6f);
        }

        [Test]
        public void HintsSayWhatToDo()
        {
            Assert.AreEqual("Move back so the whole tool is in view.", LiveCheckGate.Hint(LiveCheckState.MoveBack));
            Assert.AreEqual("Hold still...", LiveCheckGate.Hint(LiveCheckState.HoldStill));
        }
    }

    public class BoxSmootherTests
    {
        [Test]
        public void AStillToolKeepsAStillBoxDespiteJitter()
        {
            var smoother = new BoxSmoother();
            var rnd = new System.Random(1);
            DetectedBox? shown = null;
            for (var i = 0; i < 30; i++)
            {
                var j = (float)(rnd.NextDouble() * 16 - 8);
                shown = smoother.Update(new DetectedBox(300 + j, 400 - j, 700 + j, 900 + j, 0.9f, 0), i / 15f);
            }
            Assert.IsTrue(shown.HasValue);
            Assert.AreEqual(300, shown.Value.X1, 4f);
            Assert.AreEqual(700, shown.Value.X2, 4f);
        }

        [Test]
        public void FollowsAMovingTool()
        {
            var smoother = new BoxSmoother();
            DetectedBox? shown = null;
            for (var i = 0; i <= 15; i++)
            {
                var x = 200 + 20 * i;
                shown = smoother.Update(new DetectedBox(x, 400, x + 400, 900, 0.9f, 0), i / 15f);
            }
            // 300 px a second: the box is close behind, not stuck where it started.
            Assert.Greater(shown.Value.X1, 440f);
            Assert.LessOrEqual(shown.Value.X1, 500.01f);
        }

        [Test]
        public void HoldsTheBoxThroughAShortMissThenLetsGo()
        {
            var smoother = new BoxSmoother();
            var box = new DetectedBox(300, 400, 700, 900, 0.9f, 0);
            smoother.Update(box, 0f);
            Assert.IsTrue(smoother.Update(null, 0.2f).HasValue);
            Assert.IsFalse(smoother.Update(null, 0.5f).HasValue);
        }

        [Test]
        public void JumpsToABoxSomewhereElse()
        {
            var smoother = new BoxSmoother();
            for (var i = 0; i < 10; i++) smoother.Update(new DetectedBox(0, 0, 200, 200, 0.9f, 0), i / 15f);
            var moved = smoother.Update(new DetectedBox(800, 800, 1000, 1000, 0.9f, 0), 11 / 15f);
            Assert.AreEqual(800, moved.Value.X1, 0.01f);
        }
    }

    public class LivePerfTests
    {
        [Test]
        public void ReportsRateAndPercentilesEverySoOften()
        {
            var perf = new LivePerf();
            for (var i = 0; i < 20; i++) perf.Add(20 + i, 5, i * 0.25f);
            Assert.IsNull(perf.Report(4f, 5f));
            var line = perf.Report(5f, 5f, ", battery 50%");
            StringAssert.StartsWith("[live-perf] 4.0/s, detector p50 30 ms p95 38 ms, main 5.0 ms", line);
            StringAssert.EndsWith("battery 50%", line);
            Assert.IsNull(perf.Report(6f, 5f));
        }
    }
}
