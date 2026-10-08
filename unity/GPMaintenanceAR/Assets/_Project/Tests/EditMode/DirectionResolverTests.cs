using System;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class DirectionResolverTests
    {
        private DirectionResolver _resolver;

        [SetUp]
        public void SetUp() => _resolver = new DirectionResolver(new GuidanceSettings());

        // Facing +Z (forward) in every case; only the target moves around.
        [TestCase(0f, 10f, GuidanceCue.Forward)]
        [TestCase(10f, 0f, GuidanceCue.Right)]
        [TestCase(-10f, 0f, GuidanceCue.Left)]
        [TestCase(0f, -10f, GuidanceCue.Backward)]
        [TestCase(3f, 10f, GuidanceCue.Forward)]   // ~17 degrees off, still "forward"
        [TestCase(10f, 10f, GuidanceCue.Right)]    // 45 degrees, time to turn
        public void PicksArrowFromAngle(float tx, float tz, GuidanceCue expected)
        {
            Assert.AreEqual(expected, _resolver.Resolve(0f, 1f, tx, tz));
        }

        [Test]
        public void SaysCloseInsideCloseDistance()
        {
            Assert.AreEqual(GuidanceCue.ToolClose, _resolver.Resolve(0f, 1f, 0f, 2.5f));
        }

        [Test]
        public void SaysReachedInsideReachedDistance()
        {
            Assert.AreEqual(GuidanceCue.Reached, _resolver.Resolve(0f, 1f, 0.5f, 0.5f));
        }

        [Test]
        public void SignedAngleIsPositiveToTheRight()
        {
            Assert.AreEqual(90f, DirectionResolver.SignedAngleDegrees(0f, 1f, 1f, 0f), 0.01f);
            Assert.AreEqual(-90f, DirectionResolver.SignedAngleDegrees(0f, 1f, -1f, 0f), 0.01f);
        }

        [Test]
        public void GivesNoArrowWhenThePhonePointsAtTheFloor()
        {
            // Camera forward is almost straight down: its ground-plane part is tiny and unreliable.
            Assert.AreEqual(GuidanceCue.None, _resolver.Resolve(0.01f, 0.02f, 5f, 5f));
        }

        [Test]
        public void StillSaysReachedWhenThePhonePointsAtTheFloor()
        {
            // Looking down at the tool you are standing next to is the normal way to find it.
            Assert.AreEqual(GuidanceCue.Reached, _resolver.Resolve(0f, 0f, 0.3f, 0.2f));
        }

        [TestCase(float.NaN, 1f, 5f, 5f)]
        [TestCase(0f, 1f, float.PositiveInfinity, 5f)]
        [TestCase(0f, 1f, 5f, float.NaN)]
        public void GivesNoArrowForBrokenTrackingNumbers(float fx, float fz, float tx, float tz)
        {
            Assert.AreEqual(GuidanceCue.None, _resolver.Resolve(fx, fz, tx, tz));
        }

        [Test]
        public void RefusesSettingsThatContradictThemselves()
        {
            Assert.Throws<ArgumentException>(() => new DirectionResolver(new GuidanceSettings { ReachedDistance = 5f, CloseDistance = 3f }));
            Assert.Throws<ArgumentException>(() => new DirectionResolver(new GuidanceSettings { ForwardHalfAngle = 160f, BackwardHalfAngle = 150f }));
            Assert.Throws<ArgumentNullException>(() => new DirectionResolver(null));
        }

        [Test]
        public void DirectionOnlyIgnoresHowFarTheTargetIs()
        {
            var resolver = new DirectionResolver(new GuidanceSettings());
            // Half a metre straight ahead would be "reached" by distance; here it is just "forward".
            Assert.AreEqual(GuidanceCue.Forward, resolver.ResolveDirection(0, 1, 0, 0.5f));
            Assert.AreEqual(GuidanceCue.Right, resolver.ResolveDirection(0, 1, 0.5f, 0));
            Assert.AreEqual(GuidanceCue.Backward, resolver.ResolveDirection(0, 1, 0, -0.5f));
            Assert.AreEqual(GuidanceCue.None, resolver.ResolveDirection(0, 0, 0, 5));
            Assert.AreEqual(GuidanceCue.None, resolver.ResolveDirection(float.NaN, 1, 0, 5));
        }
    }
}
