using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class HoldOffsetLearnerTests
    {
        [Test]
        public void StartsFromTheMeasuredOffset()
        {
            Assert.AreEqual(42f, new HoldOffsetLearner().OffsetDegrees, 0.01f);
        }

        [Test]
        public void MovesTowardsWhatTheTurnsSay()
        {
            var learner = new HoldOffsetLearner();
            for (var i = 0; i < 3; i++) learner.Observe(10f);
            // Three lessons against a prior worth three: halfway.
            Assert.AreEqual(26f, learner.OffsetDegrees, 1f);
            for (var i = 0; i < 20; i++) learner.Observe(10f);
            Assert.AreEqual(10f, learner.OffsetDegrees, 4f);
        }

        [Test]
        public void AveragesOnTheCircle()
        {
            var learner = new HoldOffsetLearner(350f, 1f);
            learner.Observe(10f);
            Assert.AreEqual(0f, learner.OffsetDegrees, 0.01f);
        }

        [Test]
        public void KeepsFollowingTheUsersAfterManyLessons()
        {
            var learner = new HoldOffsetLearner();
            for (var i = 0; i < 100; i++) learner.Observe(40f);
            for (var i = 0; i < 15; i++) learner.Observe(0f);
            // Half the evidence is now the new hold; the offset is well on its way.
            Assert.Less(learner.OffsetDegrees, 25f);
        }

        [Test]
        public void ResumesFromASavedState()
        {
            var learner = new HoldOffsetLearner();
            learner.Observe(20f);
            var resumed = new HoldOffsetLearner(learner.OffsetDegrees, learner.Weight);
            Assert.AreEqual(learner.OffsetDegrees, resumed.OffsetDegrees, 0.01f);
            Assert.AreEqual(learner.Weight, resumed.Weight, 0.01f);
        }

        [Test]
        public void IgnoresNonsense()
        {
            var learner = new HoldOffsetLearner(float.NaN, 5f);
            Assert.AreEqual(42f, learner.OffsetDegrees, 0.01f);
            learner.Observe(float.NaN);
            learner.Observe(10f, 0f);
            Assert.AreEqual(42f, learner.OffsetDegrees, 0.01f);
        }
    }
}
