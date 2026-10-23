using System;
using GP.Core.Domain;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class ReceiverTargetTests
    {
        private static readonly DateTime Now = new DateTime(2026, 10, 23, 10, 0, 0, DateTimeKind.Utc);

        private static RoomPlan Workshop(MarkerPlacement? marker = null) =>
            new RoomPlan("workshop", "Workshop", 0f, 3.9f, 0f, 6.5f, Array.Empty<RoomReceiver>(), marker);

        private static ToolPosition At(float x, float z, float confidence = 0.8f, DateTime? at = null, string room = "workshop") =>
            new ToolPosition("b", room, x, z, confidence, 4, at ?? Now);

        [Test]
        public void WithTheMarkerInTheFrontLeftCornerTheMetresAreTheSame()
        {
            Assert.IsTrue(ReceiverTarget.TryGet(At(1.2f, 1.6f), Workshop(), Now, out var x, out var z));
            Assert.AreEqual(1.2f, x, 0.001f);
            Assert.AreEqual(1.6f, z, 0.001f);
        }

        [Test]
        public void AMarkerAwayFromTheCornerShiftsTheTarget()
        {
            var room = Workshop(new MarkerPlacement(0.5f, 0.4f, 0f));
            Assert.IsTrue(ReceiverTarget.TryGet(At(1.2f, 1.6f), room, Now, out var x, out var z));
            Assert.AreEqual(0.7f, x, 0.001f);
            Assert.AreEqual(1.2f, z, 0.001f);
        }

        [Test]
        public void AMarkerTurnedToTheRightPutsTheRightWallAhead()
        {
            // The top of the print points along the door wall: a tool 2 m to the right is straight ahead of it.
            ReceiverTarget.ToMarkerSpace(2f, 0f, new MarkerPlacement(0f, 0f, 90f), out var x, out var z);
            Assert.AreEqual(0f, x, 0.001f);
            Assert.AreEqual(2f, z, 0.001f);
            // And a tool straight into the room is to the marker's left.
            ReceiverTarget.ToMarkerSpace(0f, 3f, new MarkerPlacement(0f, 0f, 90f), out x, out z);
            Assert.AreEqual(-3f, x, 0.001f);
            Assert.AreEqual(0f, z, 0.001f);
        }

        [Test]
        public void AMarkerFacingTheDoorFlipsBothAxes()
        {
            ReceiverTarget.ToMarkerSpace(1f, 2f, new MarkerPlacement(0f, 0f, 180f), out var x, out var z);
            Assert.AreEqual(-1f, x, 0.001f);
            Assert.AreEqual(-2f, z, 0.001f);
        }

        [Test]
        public void AVagueFixIsNotAimedAt()
        {
            Assert.IsFalse(ReceiverTarget.TryGet(At(1f, 1f, confidence: 0.2f), Workshop(), Now, out _, out _));
        }

        [Test]
        public void AnOldFixIsNotAimedAt()
        {
            Assert.IsFalse(ReceiverTarget.TryGet(At(1f, 1f, at: Now.AddMinutes(-3)), Workshop(), Now, out _, out _));
            Assert.IsTrue(ReceiverTarget.TryGet(At(1f, 1f, at: Now.AddSeconds(-65)), Workshop(), Now, out _, out _));
        }

        [Test]
        public void AFixInAnotherRoomOrWithNoPlanIsNotAimedAt()
        {
            Assert.IsFalse(ReceiverTarget.TryGet(At(1f, 1f, room: "yard"), Workshop(), Now, out _, out _));
            Assert.IsFalse(ReceiverTarget.TryGet(At(1f, 1f), null, Now, out _, out _));
            Assert.IsFalse(ReceiverTarget.TryGet(null, Workshop(), Now, out _, out _));
        }
    }
}
