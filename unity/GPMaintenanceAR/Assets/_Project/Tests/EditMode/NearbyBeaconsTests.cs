using System.Linq;
using GP.Core.Navigation;
using GP.Core.Services;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class NearbyBeaconsTests
    {
        private const string Wrench = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1";
        private const string Gauge = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:3";
        private const string Drill = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:2";

        [Test]
        public void ListsNearestFirst()
        {
            var nearby = new NearbyBeacons();
            nearby.Update(Wrench, BeaconProximity.Far, -85);
            nearby.Update(Gauge, BeaconProximity.Immediate, -40);
            nearby.Update(Drill, BeaconProximity.Near, -72);

            var list = nearby.Nearest(10);
            Assert.AreEqual(new[] { Gauge, Drill, Wrench }, list.Select(r => r.BeaconId).ToArray());
            Assert.AreEqual(BeaconProximity.Immediate, list[0].Proximity);
        }

        [Test]
        public void AtTheSameStepTheStrongerSignalComesFirst()
        {
            var nearby = new NearbyBeacons();
            nearby.Update(Wrench, BeaconProximity.Near, -78);
            nearby.Update(Gauge, BeaconProximity.Near, -70);
            Assert.AreEqual(Gauge, nearby.Nearest(10)[0].BeaconId);
        }

        [Test]
        public void KeepsAFixedOrderWhenTheSignalIsTheSame()
        {
            var nearby = new NearbyBeacons();
            nearby.Update(Gauge, BeaconProximity.Near, -70);
            nearby.Update(Wrench, BeaconProximity.Near, -70);
            Assert.AreEqual(Wrench, nearby.Nearest(10)[0].BeaconId);
        }

        [Test]
        public void DropsABeaconThatWentQuiet()
        {
            var nearby = new NearbyBeacons();
            nearby.Update(Wrench, BeaconProximity.Close, -60);
            nearby.Update(Wrench, BeaconProximity.Unknown, 0);
            Assert.IsEmpty(nearby.Nearest(10));
            Assert.AreEqual(BeaconProximity.Unknown, nearby.ProximityOf(Wrench));
            Assert.IsNull(nearby.ReadingOf(Wrench));
        }

        [Test]
        public void GivesARoughDistanceFromTheSignal()
        {
            var nearby = new NearbyBeacons();
            nearby.Update(Wrench, BeaconProximity.Close, -64);
            Assert.AreEqual(1f, nearby.ReadingOf(Wrench).Value.Metres.Value, 0.01f);
        }

        [Test]
        public void TheDistanceHoldsStillWhileTheSignalWobbles()
        {
            var nearby = new NearbyBeacons();
            nearby.Update(Wrench, BeaconProximity.Near, -75);
            var first = nearby.ReadingOf(Wrench).Value.Metres;
            nearby.Update(Wrench, BeaconProximity.Near, -73);
            nearby.Update(Wrench, BeaconProximity.Near, -77);
            Assert.AreEqual(first, nearby.ReadingOf(Wrench).Value.Metres);
            Assert.AreEqual(-77, nearby.ReadingOf(Wrench).Value.SmoothedRssi);
        }

        [Test]
        public void ShowsAtMostTheAskedNumber()
        {
            var nearby = new NearbyBeacons();
            nearby.Update(Wrench, BeaconProximity.Close, -60);
            nearby.Update(Drill, BeaconProximity.Close, -61);
            Assert.AreEqual(1, nearby.Nearest(1).Count);
            Assert.IsEmpty(nearby.Nearest(-1));
        }

        [Test]
        public void SaysChangedOnlyWhenSomethingChanged()
        {
            var nearby = new NearbyBeacons();
            var changes = 0;
            nearby.Changed += () => changes++;

            nearby.Update(Wrench, BeaconProximity.Near, -75);
            nearby.Update(Wrench, BeaconProximity.Near, -75);
            nearby.Update(Drill, BeaconProximity.Unknown, 0);
            nearby.Update(null, BeaconProximity.Close, -60);
            Assert.AreEqual(1, changes);

            nearby.Update(Wrench, BeaconProximity.Near, -73);
            nearby.Update(Wrench, BeaconProximity.Close, -63);
            nearby.Clear();
            nearby.Clear();
            Assert.AreEqual(4, changes);
        }
    }
}
