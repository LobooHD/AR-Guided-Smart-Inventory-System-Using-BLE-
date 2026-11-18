using GP.Core.Ar;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>How good the line-up has to be for a pin depends on how near the user stands.</summary>
    public class ArFinderPinGateTests
    {
        [Test]
        public void APinTooRoughFromNearbyGoesUpFromAcrossTheRoomAndThenStays()
        {
            // A short walk that ends a step from the tool: lined up, but not well enough for there.
            var sim = new WalkSimulation(3).LShapedWalk();
            var rig = new ArFinderRig();
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            rig.Walk(sim, 40);
            Assert.IsFalse(rig.State.HasPin);
            Assert.AreEqual(ArFinderStatus.LiningUp, rig.State.Status);
            Assert.Greater(rig.State.Progress, 0.3, "there is a line-up; it is only too rough");

            // No new document, so the line-up stays as it is while the user walks away.
            var here = sim.Truth.ToSession(sim.PositionAt(40));
            var far = sim.Truth.ToSession(new FloorPoint(0.8, 0.8));
            rig.Frame(here.X, here.Z);
            rig.WalkTo(far.X, far.Z);
            Assert.IsTrue(rig.State.HasPin, "from across the room a rough pin shows the way");

            rig.WalkTo(here.X, here.Z);
            Assert.IsTrue(rig.State.HasPin, "a pin that is up stays up on the way to it");
        }
    }
}
