using GP.Core.Ar;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>The tool's own beacon in the camera view: the one part that needs no camera.</summary>
    public class ArFinderSignalTests
    {
        [Test]
        public void HeldAgainstTheToolCountsEvenWhenTheCameraSeesNothing()
        {
            // A phone held to a tool has its lens against it: the camera loses its place just then.
            var rig = new ArFinderRig();
            rig.Frame(1, 1);
            rig.Hear(BeaconProximity.Immediate, -40);
            rig.Frame(1, 1, tracking: false);
            Assert.AreEqual(ArFinderStatus.Found, rig.State.Status);
            // Nothing is drawn while the camera doesn't know where it is.
            Assert.IsFalse(rig.State.HasPin);
            rig.Frame(1, 1, afterSeconds: 2, tracking: false);
            Assert.AreEqual(ArFinderStatus.Found, rig.State.Status);
        }

        [Test]
        public void ReachedOutlastsAFlickerOfTheReadingButNotForLong()
        {
            var rig = new ArFinderRig();
            rig.Frame(0, 0);
            rig.Touch(0, 0);
            rig.Hear(BeaconProximity.Close);
            rig.Frame(0, 0, afterSeconds: 1);
            Assert.AreEqual(ArFinderStatus.Found, rig.State.Status);
            rig.Frame(0, 0, afterSeconds: ArFinderTuning.HeldSeconds);
            Assert.AreEqual(ArFinderStatus.Close, rig.State.Status);
        }

        [TestCase(ArCamera.Starting, ArFinderStatus.Starting)]
        [TestCase(ArCamera.NotAllowed, ArFinderStatus.NeedsCamera)]
        [TestCase(ArCamera.Unavailable, ArFinderStatus.Unavailable)]
        public void WithoutTheCameraTheSignalIsStillShownAndTheToolStillReached(ArCamera camera, ArFinderStatus expected)
        {
            var rig = new ArFinderRig(cameraRunning: false);
            rig.Session.Camera(camera);
            rig.Hear(BeaconProximity.Near, -60);
            rig.Clock.Seconds += 0.2;
            rig.Session.Tick();
            Assert.AreEqual(expected, rig.State.Status);
            Assert.IsTrue(rig.State.Heard);
            Assert.Greater(rig.State.Signal, 0);

            rig.Hear(BeaconProximity.Immediate, -40);
            rig.Clock.Seconds += 0.2;
            rig.Session.Tick();
            Assert.AreEqual(ArFinderStatus.Found, rig.State.Status);
        }

        [Test]
        public void TheSignalRisesAsThePhoneNearsTheToolAndIsNothingWhenNotHeard()
        {
            var rig = new ArFinderRig();
            rig.Frame(0, 0);
            Assert.IsFalse(rig.State.Heard);
            Assert.AreEqual(0, rig.State.Signal);

            var last = 0.0;
            foreach (var (proximity, rssi) in new[] { (BeaconProximity.Far, -85), (BeaconProximity.Near, -72), (BeaconProximity.Close, -60), (BeaconProximity.Close, -50) })
            {
                rig.Hear(proximity, rssi);
                rig.Frame(0, 0);
                Assert.IsTrue(rig.State.Heard);
                Assert.Greater(rig.State.Signal, last, $"{rssi} dBm");
                last = rig.State.Signal;
            }
            Assert.LessOrEqual(last, 1.0);
        }

        [Test]
        public void ACameraThatNeverFindsItsPlaceSaysSoInsteadOfStartingForever()
        {
            var rig = new ArFinderRig();
            rig.Frame(0, 0, tracking: false);
            Assert.AreEqual(ArFinderStatus.Starting, rig.State.Status);
            rig.Frame(0, 0, afterSeconds: ArFinderTuning.StartPatienceSeconds + 0.1, tracking: false);
            Assert.AreEqual(ArFinderStatus.LiningUp, rig.State.Status);
            Assert.AreEqual(ArFinderIssue.CameraLost, rig.State.Issue);
            // The first sight of the room and it lines up like any other search.
            rig.Frame(0, 0);
            Assert.AreEqual(ArFinderIssue.Walk, rig.State.Issue);
        }
    }
}
