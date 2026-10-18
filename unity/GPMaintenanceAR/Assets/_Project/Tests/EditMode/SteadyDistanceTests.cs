using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class SteadyDistanceTests
    {
        [Test]
        public void TheFirstReadingIsShownAsIs()
        {
            Assert.AreEqual(-70, new SteadyDistance().Push(-70), 0.001);
        }

        [Test]
        public void ASignalWobblingOnTheSpotKeepsOneNumber()
        {
            var steady = new SteadyDistance();
            var first = steady.Push(-75);
            foreach (var rssi in new[] { -73, -77, -74, -76, -72, -78, -75, -73, -77 })
                Assert.AreEqual(first, steady.Push(rssi), 0.001);
        }

        [Test]
        public void WalkingCloserMovesTheNumber()
        {
            var steady = new SteadyDistance();
            steady.Push(-80);
            double last = 0;
            for (var rssi = -80; rssi <= -65; rssi++) last = steady.Push(rssi);
            Assert.Greater(last, -72);
        }

        [Test]
        public void OneSpikeDoesNotMoveIt()
        {
            var steady = new SteadyDistance();
            for (var i = 0; i < 8; i++) steady.Push(-75);
            Assert.AreEqual(-75, steady.Push(-60), 0.001);
        }
    }
}
