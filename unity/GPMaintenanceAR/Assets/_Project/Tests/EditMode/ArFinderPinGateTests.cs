using GP.Core.Ar;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>How good the line-up has to be for a pin depends on how near the user stands.</summary>
    public class ArFinderPinGateTests
    {
        /// <summary>
        /// A short walk that ends with a line-up likely a little over PinNearMetres off at the
        /// tool: too rough for a pin next to the user, good enough from across the room. Picked
        /// by that number, not by a seed that happens to give it.
        /// </summary>
        private static ArFinderRig AfterAShortWalk(out FloorPoint here, out FloorPoint acrossTheRoom)
        {
            // The longest walk first: a line-up this rough after a long walk is the rarer and the harder case.
            foreach (var seconds in new[] { 40, 20, 12 })
                for (ulong seed = 1; seed <= 12; seed++)
                {
                    var sim = new WalkSimulation(seed).LShapedWalk();
                    var rig = new ArFinderRig();
                    rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
                    rig.Walk(sim, seconds);
                    if (rig.State.HasPin || rig.State.Progress <= 0.3) continue;
                    // The bar is 0.3 + 0.7 x (PinNearMetres / likely error at the tool) while there is no pin.
                    var likelyError = 0.7 * ArFinderTuning.PinNearMetres / (rig.State.Progress - 0.3);
                    if (likelyError < ArFinderTuning.PinNearMetres + 0.1 || likelyError > ArFinderTuning.PinNearMetres + 0.5) continue;
                    here = sim.Truth.ToSession(sim.PositionAt(seconds));
                    acrossTheRoom = sim.Truth.ToSession(new FloorPoint(0.8, 0.8));
                    // No document comes after this, so the line-up stays as it is wherever the user walks.
                    rig.Frame(here.X, here.Z);
                    return rig;
                }
            throw new AssertionException("No simulated walk ends with a line-up just too rough for a pin next to the user.");
        }

        [Test]
        public void APinTooRoughFromNearbyGoesUpFromAcrossTheRoomAndThenStays()
        {
            var rig = AfterAShortWalk(out var here, out var acrossTheRoom);
            Assert.AreEqual(ArFinderStatus.LiningUp, rig.State.Status);

            rig.WalkTo(acrossTheRoom.X, acrossTheRoom.Z);
            Assert.IsTrue(rig.State.HasPin, "from across the room a rough pin shows the way");

            rig.WalkTo(here.X, here.Z);
            Assert.IsTrue(rig.State.HasPin, "a pin that is up stays up on the way to it");
        }

        [Test]
        public void TheBarDoesNotRunBackWhenTheUserWalksTowardsTheTool()
        {
            var rig = AfterAShortWalk(out var here, out _);
            var bar = rig.State.Progress;

            // A step away and back: the line-up is the same, so the bar is.
            rig.WalkTo(here.X + 1.0, here.Z);
            Assert.IsFalse(rig.State.HasPin);
            Assert.AreEqual(bar, rig.State.Progress, 1e-9);
            rig.WalkTo(here.X, here.Z);
            Assert.AreEqual(bar, rig.State.Progress, 1e-9);
        }
    }
}
