using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Services;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class BeaconTwinsTests
    {
        private const string Tool = BeaconId.ProjectUuid + ":1:1";
        private const string On38 = BeaconId.ProjectUuid + ":38:1";
        private const string On39 = BeaconId.ProjectUuid + ":39:1";

        [Test]
        public void ChannelSetsAreTheirTool()
        {
            Assert.AreEqual(Tool, BeaconId.ToolOf(On38));
            Assert.AreEqual(Tool, BeaconId.ToolOf(On39));
            Assert.AreEqual(Tool, BeaconId.ToolOf(Tool));
            Assert.AreEqual(BeaconId.ForPhone(38), BeaconId.ToolOf(BeaconId.ForPhone(38)));
        }

        [Test]
        public void TheToolReadsAsItsStrongestSet()
        {
            var twins = new BeaconTwins();
            Assert.AreEqual((Tool, BeaconProximity.Near, -70), twins.Update(Tool, BeaconProximity.Near, -70));
            Assert.AreEqual((Tool, BeaconProximity.Close, -61), twins.Update(On38, BeaconProximity.Close, -61));
            Assert.AreEqual((Tool, BeaconProximity.Close, -61), twins.Update(On39, BeaconProximity.Near, -66));
        }

        [Test]
        public void TheToolIsLostOnlyWhenEverySetIs()
        {
            var twins = new BeaconTwins();
            twins.Update(Tool, BeaconProximity.Near, -70);
            twins.Update(On38, BeaconProximity.Close, -61);
            Assert.AreEqual((Tool, BeaconProximity.Near, -70), twins.Update(On38, BeaconProximity.Unknown, 0));
            Assert.AreEqual((Tool, BeaconProximity.Unknown, 0), twins.Update(Tool, BeaconProximity.Unknown, 0));
            // Losing what was never heard says lost, and keeps nothing.
            Assert.AreEqual((Tool, BeaconProximity.Unknown, 0), twins.Update(On39, BeaconProximity.Unknown, 0));
        }

        [Test]
        public void AToolWithOneSetPassesStraightThrough()
        {
            var twins = new BeaconTwins();
            Assert.AreEqual((Tool, BeaconProximity.Immediate, -45), twins.Update(Tool, BeaconProximity.Immediate, -45));
            Assert.AreEqual((Tool, BeaconProximity.Unknown, 0), twins.Update(Tool, BeaconProximity.Unknown, 0));
        }

        [Test]
        public void ClearForgetsEverySet()
        {
            var twins = new BeaconTwins();
            twins.Update(On38, BeaconProximity.Close, -61);
            twins.Clear();
            Assert.AreEqual((Tool, BeaconProximity.Unknown, 0), twins.Update(Tool, BeaconProximity.Unknown, 0));
        }
    }
}
