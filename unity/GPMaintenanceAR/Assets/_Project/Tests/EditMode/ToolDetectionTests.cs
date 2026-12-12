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
        public void HintsSayWhatToDo()
        {
            Assert.AreEqual("Move back so the whole tool is in view.", LiveCheckGate.Hint(LiveCheckState.MoveBack));
            Assert.AreEqual("Hold still...", LiveCheckGate.Hint(LiveCheckState.HoldStill));
        }
    }
}
