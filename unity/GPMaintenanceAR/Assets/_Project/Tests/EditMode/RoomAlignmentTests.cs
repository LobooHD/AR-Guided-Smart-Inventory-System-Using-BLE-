using System;
using GP.Core.Ar;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class RoomAlignmentTests
    {
        private const double Tolerance = 1e-9;

        [Test]
        public void ToRoomAndBackIsWhereItStarted()
        {
            var alignment = new RoomAlignment(1.1, 2.5, -4.0);
            var session = new FloorPoint(0.7, -3.2);
            var back = alignment.ToSession(alignment.ToRoom(session));
            Assert.AreEqual(session.X, back.X, Tolerance);
            Assert.AreEqual(session.Z, back.Z, Tolerance);
        }

        [Test]
        public void AQuarterTurnTakesTheSessionsXToTheRoomsZ()
        {
            var alignment = new RoomAlignment(Math.PI / 2, 0, 0);
            var room = alignment.ToRoom(new FloorPoint(1, 0));
            Assert.AreEqual(0, room.X, Tolerance);
            Assert.AreEqual(1, room.Z, Tolerance);
        }

        // A Unity transform at RoomOriginInSession, turned RoomYawInSessionDegrees about Y, must put a
        // child at local (x, 0, z) exactly where ToSession says. Unity's turn about Y, written out:
        // (x, z) -> (x cos a + z sin a, -x sin a + z cos a).
        [TestCase(0.0)]
        [TestCase(0.6)]
        [TestCase(-2.4)]
        [TestCase(3.0)]
        public void TheRoomAsAUnityObjectPutsItsChildrenWhereToSessionDoes(double yaw)
        {
            var alignment = new RoomAlignment(yaw, 1.5, -0.75);
            var origin = alignment.RoomOriginInSession;
            var a = alignment.RoomYawInSessionDegrees * Math.PI / 180.0;
            foreach (var room in new[] { new FloorPoint(0, 0), new FloorPoint(3.89, 0), new FloorPoint(1.2, 6.43) })
            {
                var unityX = origin.X + room.X * Math.Cos(a) + room.Z * Math.Sin(a);
                var unityZ = origin.Z - room.X * Math.Sin(a) + room.Z * Math.Cos(a);
                var expected = alignment.ToSession(room);
                Assert.AreEqual(expected.X, unityX, 1e-9);
                Assert.AreEqual(expected.Z, unityZ, 1e-9);
            }
        }

        [Test]
        public void AnglesWrapAndCompareTheShortWayRound()
        {
            Assert.AreEqual(Math.PI - 0.1, new RoomAlignment(-Math.PI - 0.1, 0, 0).YawRadians, Tolerance);
            Assert.AreEqual(0.2, RoomAlignment.AngleBetween(Math.PI - 0.1, -Math.PI + 0.1), Tolerance);
            Assert.AreEqual(0, RoomAlignment.WrapAngle(double.NaN));
        }
    }
}
