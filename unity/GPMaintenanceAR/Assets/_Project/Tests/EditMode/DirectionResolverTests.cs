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
    }
}
