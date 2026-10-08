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
            nearby.Update(Wrench, BeaconProximity.Far);
            nearby.Update(Gauge, BeaconProximity.Immediate);
            nearby.Update(Drill, BeaconProximity.Near);

            var list = nearby.Nearest(10);
            Assert.AreEqual(new[] { Gauge, Drill, Wrench }, new[] { list[0].Key, list[1].Key, list[2].Key });
            Assert.AreEqual(BeaconProximity.Immediate, list[0].Value);
        }

        [Test]
        public void KeepsAFixedOrderAtTheSameStep()
        {
            var nearby = new NearbyBeacons();
            nearby.Update(Gauge, BeaconProximity.Near);
            nearby.Update(Wrench, BeaconProximity.Near);
            Assert.AreEqual(Wrench, nearby.Nearest(10)[0].Key);
        }

        [Test]
        public void DropsABeaconThatWentQuiet()
        {
            var nearby = new NearbyBeacons();
            nearby.Update(Wrench, BeaconProximity.Close);
            nearby.Update(Wrench, BeaconProximity.Unknown);
            Assert.IsEmpty(nearby.Nearest(10));
            Assert.AreEqual(BeaconProximity.Unknown, nearby.ProximityOf(Wrench));
        }

        [Test]
        public void ShowsAtMostTheAskedNumber()
        {
            var nearby = new NearbyBeacons();
            nearby.Update(Wrench, BeaconProximity.Close);
            nearby.Update(Drill, BeaconProximity.Close);
            Assert.AreEqual(1, nearby.Nearest(1).Count);
            Assert.IsEmpty(nearby.Nearest(-1));
        }

        [Test]
        public void SaysChangedOnlyWhenSomethingChanged()
        {
            var nearby = new NearbyBeacons();
            var changes = 0;
            nearby.Changed += () => changes++;

            nearby.Update(Wrench, BeaconProximity.Near);
            nearby.Update(Wrench, BeaconProximity.Near);
            nearby.Update(Drill, BeaconProximity.Unknown);
            nearby.Update(null, BeaconProximity.Close);
            Assert.AreEqual(1, changes);

            nearby.Update(Wrench, BeaconProximity.Close);
            nearby.Clear();
            nearby.Clear();
            Assert.AreEqual(3, changes);
        }
    }
}
