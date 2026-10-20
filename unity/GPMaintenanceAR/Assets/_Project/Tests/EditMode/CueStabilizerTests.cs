using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class CueStabilizerTests
    {
        [Test]
        public void TakesFirstCueStraightAway()
        {
            var stabilizer = new CueStabilizer(3);
            Assert.AreEqual(GuidanceCue.Left, stabilizer.Push(GuidanceCue.Left));
        }

        [Test]
        public void IgnoresOneFrameFlicker()
        {
            var stabilizer = new CueStabilizer(3);
            stabilizer.Push(GuidanceCue.Forward);
            stabilizer.Push(GuidanceCue.Left);
            Assert.AreEqual(GuidanceCue.Forward, stabilizer.Push(GuidanceCue.Forward));
        }

        [Test]
        public void SwitchesAfterEnoughFrames()
        {
            var stabilizer = new CueStabilizer(3);
            stabilizer.Push(GuidanceCue.Forward);
            stabilizer.Push(GuidanceCue.Left);
            stabilizer.Push(GuidanceCue.Left);
            Assert.AreEqual(GuidanceCue.Left, stabilizer.Push(GuidanceCue.Left));
        }

        [Test]
        public void ReachedWinsImmediately()
        {
            var stabilizer = new CueStabilizer(10);
            stabilizer.Push(GuidanceCue.ToolClose);
            Assert.AreEqual(GuidanceCue.Reached, stabilizer.Push(GuidanceCue.Reached));
        }

        [Test]
        public void FramesWithNoAnswerKeepTheCurrentArrow()
        {
            var stabilizer = new CueStabilizer(2);
            stabilizer.Push(GuidanceCue.Right);
            for (var i = 0; i < 10; i++) Assert.AreEqual(GuidanceCue.Right, stabilizer.Push(GuidanceCue.None));
        }

        [Test]
        public void PushOrClearDropsTheCueWhenThereIsNoAnswer()
        {
            var stabilizer = new CueStabilizer(8);
            stabilizer.PushOrClear(GuidanceCue.Reached);
            Assert.AreEqual(GuidanceCue.None, stabilizer.PushOrClear(GuidanceCue.None));
            Assert.AreEqual(GuidanceCue.None, stabilizer.Current);
        }

        [Test]
        public void PushOrClearStillIgnoresFlicker()
        {
            var stabilizer = new CueStabilizer(3);
            stabilizer.PushOrClear(GuidanceCue.Reached);
            Assert.AreEqual(GuidanceCue.Reached, stabilizer.PushOrClear(GuidanceCue.ToolClose));
            Assert.AreEqual(GuidanceCue.Reached, stabilizer.PushOrClear(GuidanceCue.ToolClose));
            Assert.AreEqual(GuidanceCue.ToolClose, stabilizer.PushOrClear(GuidanceCue.ToolClose));
        }

        [Test]
        public void ResetStartsOver()
        {
            var stabilizer = new CueStabilizer(5);
            stabilizer.Push(GuidanceCue.Right);
            stabilizer.Reset();
            Assert.AreEqual(GuidanceCue.None, stabilizer.Current);
            Assert.AreEqual(GuidanceCue.Left, stabilizer.Push(GuidanceCue.Left));
        }
    }
}
