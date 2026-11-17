using System;
using GP.Core.Ar;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class FloorFacingTests
    {
        // A phone whose user faces along `heading` (degrees from +Z towards +X), tipped down by `pitch`.
        private static FloorPoint Facing(double headingDegrees, double pitchDownDegrees)
        {
            var h = headingDegrees * Math.PI / 180;
            var p = pitchDownDegrees * Math.PI / 180;
            var forward = (X: Math.Sin(h) * Math.Cos(p), Y: -Math.Sin(p), Z: Math.Cos(h) * Math.Cos(p));
            var up = (X: Math.Sin(h) * Math.Sin(p), Z: Math.Cos(h) * Math.Sin(p));
            return FloorFacing.Of(forward.X, forward.Y, forward.Z, up.X, up.Z);
        }

        [TestCase(0, 0)]
        [TestCase(0, 40)]
        [TestCase(0, 85)]
        [TestCase(0, 90)] // flat, screen up: the top edge points away from the user
        [TestCase(0, -90)] // flat, screen down, over the head
        [TestCase(0, -60)]
        [TestCase(135, 30)]
        [TestCase(-70, 89.9)]
        public void HoweverThePhoneIsTippedItFacesWhereTheUserFaces(double heading, double pitch)
        {
            var facing = Facing(heading, pitch);
            Assert.AreEqual(Math.Sin(heading * Math.PI / 180), facing.X, 1e-9);
            Assert.AreEqual(Math.Cos(heading * Math.PI / 180), facing.Z, 1e-9);
        }

        [Test]
        public void WithNothingToGoByItSaysSo()
        {
            var facing = FloorFacing.Of(0, 0, 0, 0, 0);
            Assert.AreEqual(0, facing.X);
            Assert.AreEqual(0, facing.Z);
        }

        // The phone held level, looking along +Z; a pin on the floor, wherever the arrow hangs.
        [TestCase(0, 1.6, 0)]      // straight ahead, near: ahead, not behind
        [TestCase(2, 2, 45)]
        [TestCase(2, 0, 90)]
        [TestCase(-2, 0, -90)]
        [TestCase(0, -3, 180)]
        public void TheBearingToASpotIsMeasuredAlongTheFloor(double dx, double dz, double expected)
        {
            var bearing = FloorFacing.BearingDegrees(FloorFacing.Of(0, 0, 1, 0, 0), dx, dz).Value;
            Assert.AreEqual(expected, Math.Abs(expected) == 180 ? Math.Abs(bearing) : bearing, 1e-9);
        }

        [Test]
        public void TheBearingDoesNotChangeWithHowFarThePhoneIsTippedDown()
        {
            // Tipped 30 degrees towards the floor: forward (0, -0.5, 0.866), up (0, 0.866, 0.5).
            var tipped = FloorFacing.Of(0, -0.5, 0.866, 0, 0.5);
            Assert.AreEqual(45, FloorFacing.BearingDegrees(tipped, 2, 2).Value, 1e-6);
        }

        [Test]
        public void AFacingThatIsNoDirectionIsNoFacing()
        {
            var f = FloorFacing.Of(double.NaN, 0, 1, 0, 0);
            Assert.IsFalse(double.IsNaN(f.X) || double.IsNaN(f.Z), "NaN in, NaN out");
            f = FloorFacing.Of(0, 1, 0, 0, 0); // looking straight up, and "up" has no part along the floor
            Assert.AreEqual(0, f.X);
            Assert.AreEqual(0, f.Z);
            f = FloorFacing.Of(1e-9, 0, 1e-9, 0, 0);
            Assert.AreEqual(0, f.X, "a tiny vector became a unit vector");
            f = FloorFacing.Of(0, 0, 1, 0, 0);
            Assert.AreEqual(1, f.Z, 1e-9);
            // Landscape: the screen is turned a quarter, so the camera's up is along the floor sideways; it must not change the answer when held level.
            f = FloorFacing.Of(0, 0, 1, 1, 0);
            Assert.AreEqual(1, f.Z, 1e-9);
            Assert.AreEqual(0, f.X, 1e-9);
        }

        [Test]
        public void WithNoFacingThereIsNoBearing()
        {
            Assert.IsNull(FloorFacing.BearingDegrees(new FloorPoint(0, 0), 1, 1));
        }
    }
}
