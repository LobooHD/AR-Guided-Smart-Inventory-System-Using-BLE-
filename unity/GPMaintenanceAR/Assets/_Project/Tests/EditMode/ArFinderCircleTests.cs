using GP.Core.Ar;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>The pin's circle (ADR 0009): what the view shows outside it, inside it and in the arrow's last metre.</summary>
    public class ArFinderCircleTests
    {
        [Test]
        public void ToASpotThePhoneTouchedTheArrowLeadsAllTheWay()
        {
            var rig = new ArFinderRig();
            rig.Touch(0, 0);
            rig.Hear(BeaconProximity.Near);
            rig.WalkTo(0, 1.0);
            rig.Frame(0, 1.0, afterSeconds: 4);
            Assert.AreEqual(ArFinderStatus.Guiding, rig.State.Status);
            Assert.IsTrue(rig.State.ArrowLeads);
            // However loudly the tool is heard from a step away: the touched spot says more than "within a few steps".
            rig.Hear(BeaconProximity.Close, ArFinderTuning.CloseBySignalDbm + 4);
            rig.Frame(0, 1.0);
            Assert.AreEqual(ArFinderStatus.Guiding, rig.State.Status);
            Assert.IsTrue(rig.State.Loud);
            Assert.IsTrue(rig.State.ArrowLeads);
            // Nearer than the last metre of a pin the receivers placed: this spot is exact.
            rig.WalkTo(0, 0.7);
            Assert.IsTrue(rig.State.ArrowLeads);
            rig.WalkTo(0, 0.4);
            Assert.AreEqual(ArFinderStatus.Close, rig.State.Status);
            Assert.IsTrue(rig.State.InCircle);
            Assert.IsFalse(rig.State.ArrowLeads);
        }

        [Test]
        public void HeardLoudlyOutsideTheCircleTheViewSaysLookAroundAndPointsNowhere()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            // What the plugin calls "close" reads from three metres off in a real room: only loud counts.
            rig.Hear(BeaconProximity.Close, ArFinderTuning.CloseBySignalDbm - 1);
            rig.Frame(here.X, here.Z);
            var outside = FarFrom(rig, here);
            rig.WalkTo(outside.X, outside.Z);
            rig.Frame(outside.X, outside.Z, afterSeconds: ArFinderTuning.CloseHeldSeconds + 1);
            Assert.AreEqual(ArFinderStatus.Guiding, rig.State.Status);
            rig.Hear(BeaconProximity.Close, ArFinderTuning.CloseBySignalDbm);
            rig.Frame(outside.X, outside.Z);
            Assert.AreEqual(ArFinderStatus.Close, rig.State.Status);
            Assert.IsTrue(rig.State.Loud);
            Assert.IsFalse(rig.State.InCircle);
            // The tool is a few steps from the phone and the circle's middle is not.
            Assert.IsFalse(rig.State.ArrowLeads);

            // A little quieter keeps it, so a reading at the line doesn't flip the headline; quieter than that lets go.
            rig.Hear(BeaconProximity.Close, ArFinderTuning.CloseBySignalUntilDbm);
            rig.Frame(outside.X, outside.Z, afterSeconds: ArFinderTuning.CloseHeldSeconds + 1);
            Assert.AreEqual(ArFinderStatus.Close, rig.State.Status);
            rig.Hear(BeaconProximity.Close, ArFinderTuning.CloseBySignalUntilDbm - 1);
            rig.Frame(outside.X, outside.Z, afterSeconds: ArFinderTuning.CloseHeldSeconds + 1);
            Assert.AreEqual(ArFinderStatus.Guiding, rig.State.Status);
            Assert.IsTrue(rig.State.ArrowLeads);

            // No reading at all is not a loud one.
            rig.Hear(BeaconProximity.Close, 0);
            rig.Frame(outside.X, outside.Z);
            Assert.AreEqual(ArFinderStatus.Guiding, rig.State.Status);
        }

        [Test]
        public void HeldToTheToolAwayFromThePinNoArrowPointsBackAtThePin()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            rig.Frame(here.X, here.Z);
            var outside = FarFrom(rig, here);
            rig.WalkTo(outside.X, outside.Z);
            Assert.IsTrue(rig.State.ArrowLeads);
            rig.Hear(BeaconProximity.Immediate, -40);
            rig.Frame(outside.X, outside.Z);
            Assert.AreEqual(ArFinderStatus.Found, rig.State.Status);
            Assert.IsFalse(rig.State.ArrowLeads);
        }

        [Test]
        public void APinThatJumpsIsACircleTheUserHasNotWalkedInto()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            rig.Hear(BeaconProximity.Near, -70);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            rig.Frame(here.X, here.Z);
            var middle = Along(rig, here, 0.3);
            rig.WalkTo(middle.X, middle.Z);
            Assert.IsTrue(rig.State.InCircle);
            Assert.IsFalse(rig.State.ArrowLeads);

            // The tool is placed further and further off, from its first place each time. What the
            // view remembered about the old circle (the slack at its line, the arrow's last metre)
            // must not carry over to one that stands somewhere else.
            var justOutside = 0;
            for (var moved = 1.0; moved <= 3.2; moved += 0.1)
            {
                rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
                rig.Frame(middle.X, middle.Z);
                Assert.IsTrue(rig.State.InCircle);
                rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z - moved);
                rig.Frame(middle.X, middle.Z);
                var away = rig.State.DistanceMetres.Value;
                var radius = rig.State.PinRadiusMetres;
                Assert.AreEqual(away < radius, rig.State.InCircle, $"{away:0.00} m from a pin that jumped {moved:0.0} m");
                Assert.AreEqual(away >= ArFinderTuning.ArrowStopsMetres, rig.State.ArrowLeads, $"{away:0.00} m from a pin that jumped {moved:0.0} m");
                if (away >= radius && away < radius + ArFinderTuning.CircleSlackMetres) justOutside++;
            }
            Assert.Greater(justOutside, 0, "no jump landed the user in the slack outside the new circle");
        }

        // A spot on the line from the pin through where the walk ended, well outside the circle.
        private static FloorPoint FarFrom(ArFinderRig rig, FloorPoint here) => Along(rig, here, rig.State.PinRadiusMetres + ArFinderTuning.CircleSlackMetres + 0.5);

        private static FloorPoint Along(ArFinderRig rig, FloorPoint here, double metresFromPin)
        {
            var pin = rig.State.Pin;
            var whole = here.DistanceTo(pin);
            return new FloorPoint(pin.X + (here.X - pin.X) * metresFromPin / whole, pin.Z + (here.Z - pin.Z) * metresFromPin / whole);
        }

        [Test]
        public void APinFromTheReceiversHasACircleThePhoneWalksIntoAndAnArrowToItsLastMetre()
        {
            var rig = ArFinderRig.WithAPin(out var sim);
            rig.Hear(BeaconProximity.Near, -70);
            var radius = rig.State.PinRadiusMetres;
            Assert.GreaterOrEqual(radius, ArFinderTuning.ZoneMetres);
            var here = sim.Truth.ToSession(sim.PositionAt(30));
            rig.Frame(here.X, here.Z);
            void Stand(double metresFromPin)
            {
                var spot = Along(rig, here, metresFromPin);
                rig.WalkTo(spot.X, spot.Z);
            }

            Stand(radius + ArFinderTuning.CircleSlackMetres + 0.3);
            Assert.AreEqual(ArFinderStatus.Guiding, rig.State.Status);
            Stand(radius + 0.1);
            Assert.AreEqual(ArFinderStatus.Guiding, rig.State.Status, "a circle walked up to from outside begins at its line");
            Stand(radius - 0.1);
            Assert.AreEqual(ArFinderStatus.Close, rig.State.Status);
            Assert.IsTrue(rig.State.InCircle);
            Assert.IsTrue(rig.State.ArrowLeads, "inside the circle the arrow goes on to the best guess");
            // A hand's sway around the line stays inside; only a real step out ends it.
            foreach (var metres in new[] { radius + 0.1, radius - 0.05, radius + 0.4 })
            {
                Stand(metres);
                Assert.IsTrue(rig.State.InCircle, $"{metres} m");
            }

            // In the last metre the arrow would only spin.
            Stand(ArFinderTuning.ArrowStopsMetres + 0.1);
            Assert.IsTrue(rig.State.ArrowLeads);
            Stand(ArFinderTuning.ArrowStopsMetres - 0.1);
            Assert.IsFalse(rig.State.ArrowLeads);
            Assert.AreEqual(ArFinderStatus.Close, rig.State.Status);
            Stand(ArFinderTuning.ArrowStopsMetres + 0.3);
            Assert.IsFalse(rig.State.ArrowLeads, "a sway at the line doesn't bring it back");
            Stand(ArFinderTuning.ArrowStopsMetres + ArFinderTuning.CircleSlackMetres + 0.1);
            Assert.IsTrue(rig.State.ArrowLeads);

            Stand(radius + ArFinderTuning.CircleSlackMetres + 0.1);
            Assert.AreEqual(ArFinderStatus.Guiding, rig.State.Status);
            Assert.IsFalse(rig.State.InCircle);
            Assert.IsTrue(rig.State.ArrowLeads);
        }
    }
}
