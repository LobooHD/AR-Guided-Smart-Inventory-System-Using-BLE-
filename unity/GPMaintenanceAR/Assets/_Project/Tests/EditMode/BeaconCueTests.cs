using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class BeaconCueTests
    {
        [TestCase(GuidanceCue.Left)]
        [TestCase(GuidanceCue.Forward)]
        [TestCase(GuidanceCue.Backward)]
        [TestCase(GuidanceCue.None)]
        public void ACloseBeaconSaysToolCloseWhateverTheArrow(GuidanceCue arCue)
        {
            Assert.AreEqual(GuidanceCue.ToolClose, BeaconCue.Blend(arCue, BeaconProximity.Close));
        }

        [TestCase(GuidanceCue.Left)]
        [TestCase(GuidanceCue.ToolClose)]
        [TestCase(GuidanceCue.None)]
        public void HoldingThePhoneAgainstTheBeaconSaysReached(GuidanceCue arCue)
        {
            Assert.AreEqual(GuidanceCue.Reached, BeaconCue.Blend(arCue, BeaconProximity.Immediate));
        }

        [Test]
        public void ReachedByArStaysReachedWhateverTheBeacon()
        {
            Assert.AreEqual(GuidanceCue.Reached, BeaconCue.Blend(GuidanceCue.Reached, BeaconProximity.Close));
            Assert.AreEqual(GuidanceCue.Reached, BeaconCue.Blend(GuidanceCue.Reached, BeaconProximity.Far));
            Assert.AreEqual(GuidanceCue.Reached, BeaconCue.Blend(GuidanceCue.Reached, BeaconProximity.Unknown));
        }

        [TestCase(BeaconProximity.Far)]
        [TestCase(BeaconProximity.Near)]
        [TestCase(BeaconProximity.Unknown)]
        public void OtherwiseTheArrowStands(BeaconProximity proximity)
        {
            Assert.AreEqual(GuidanceCue.Right, BeaconCue.Blend(GuidanceCue.Right, proximity));
            // A far beacon doesn't overrule the AR distance either; the stored spot may just be right.
            Assert.AreEqual(GuidanceCue.ToolClose, BeaconCue.Blend(GuidanceCue.ToolClose, proximity));
        }

        // Tracking with no marker seen (or a tool found by its beacon alone): the beacon is the only
        // source of a cue, so walking away must take its cue off the screen. It used to stay green.
        [TestCase(BeaconProximity.Near)]
        [TestCase(BeaconProximity.Far)]
        [TestCase(BeaconProximity.Unknown)]
        public void ReachedGoesWhenThePhoneLeavesTheBeacon(BeaconProximity after)
        {
            var stabilizer = new CueStabilizer(new GuidanceSettings().FramesToConfirmChange);
            Assert.AreEqual(GuidanceCue.Reached, stabilizer.PushOrClear(BeaconCue.Blend(GuidanceCue.None, BeaconProximity.Immediate)));
            // Straight from "held against it" to near, far or silent: packets missed while pulling away,
            // or the app paused and the scan stopped.
            Assert.AreEqual(GuidanceCue.None, stabilizer.PushOrClear(BeaconCue.Blend(GuidanceCue.None, after)));
        }

        [Test]
        public void ToolCloseGoesWhenWalkingOn()
        {
            var stabilizer = new CueStabilizer(new GuidanceSettings().FramesToConfirmChange);
            Assert.AreEqual(GuidanceCue.ToolClose, stabilizer.PushOrClear(BeaconCue.Blend(GuidanceCue.None, BeaconProximity.Close)));
            Assert.AreEqual(GuidanceCue.None, stabilizer.PushOrClear(BeaconCue.Blend(GuidanceCue.None, BeaconProximity.Near)));
        }

        [TestCase("FAR", BeaconProximity.Far)]
        [TestCase("NEAR", BeaconProximity.Near)]
        [TestCase("CLOSE", BeaconProximity.Close)]
        [TestCase("IMMEDIATE", BeaconProximity.Immediate)]
        [TestCase("close", BeaconProximity.Unknown)]
        [TestCase("", BeaconProximity.Unknown)]
        [TestCase(null, BeaconProximity.Unknown)]
        public void ReadsThePluginsWords(string text, BeaconProximity expected)
        {
            Assert.AreEqual(expected, BeaconCue.Parse(text));
        }
    }
}
