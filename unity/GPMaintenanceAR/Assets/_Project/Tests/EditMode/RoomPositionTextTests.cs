using System;
using GP.Core.Domain;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class RoomPositionTextTests
    {
        private static readonly DateTime Now = new DateTime(2026, 10, 23, 10, 0, 0, DateTimeKind.Utc);
        private static readonly RoomPlan Workshop = new RoomPlan("workshop", "Workshop", 0f, 3.9f, 0f, 6.5f,
            new[] { new RoomReceiver("r1", 0f, 0f), new RoomReceiver("r2", 3.9f, 0f) });

        private static ToolPosition At(float x, float z, float confidence, DateTime? at) =>
            new ToolPosition("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", "workshop", x, z, confidence, 4, at);

        [Test]
        public void ConfidenceUsesTheDashboardsWords()
        {
            Assert.AreEqual("Sure", RoomPositionText.ConfidenceWord(0.75f));
            Assert.AreEqual("Roughly", RoomPositionText.ConfidenceWord(0.3f));
            Assert.AreEqual("Somewhere in the room", RoomPositionText.ConfidenceWord(0.29f));
        }

        [Test]
        public void AGoodFixIsSaidFromTheDoorway()
        {
            Assert.AreEqual("About 1.2 m from the left wall, 1.6 m in from the door",
                RoomPositionText.Where(At(1.23f, 1.6f, 0.75f, Now), Workshop));
        }

        [Test]
        public void APositionJustOutsideTheBoxSitsOnTheWall()
        {
            Assert.AreEqual("About 0.0 m from the left wall, 6.5 m in from the door",
                RoomPositionText.Where(At(-0.2f, 6.9f, 0.6f, Now), Workshop));
        }

        [Test]
        public void AVagueFixOnlyNamesTheRoom()
        {
            Assert.AreEqual("Somewhere in Workshop", RoomPositionText.Where(At(1f, 1f, 0.1f, Now), Workshop));
            Assert.AreEqual("Somewhere in workshop", RoomPositionText.Where(At(1f, 1f, 0.9f, Now), null));
        }

        [Test]
        public void AFreshPositionSaysRoomConfidenceAndAge()
        {
            Assert.AreEqual("Workshop · Sure · 4 receivers · 20 s ago", RoomPositionText.Detail(At(1f, 1f, 0.8f, Now.AddSeconds(-20)), Workshop, Now));
            Assert.AreEqual("Workshop · Roughly · 4 receivers · just now", RoomPositionText.Detail(At(1f, 1f, 0.5f, Now.AddSeconds(-3)), Workshop, Now));
        }

        [Test]
        public void AnOldPositionSaysItMayBeWrong()
        {
            var old = At(1f, 1f, 0.8f, Now.AddMinutes(-5));
            Assert.IsTrue(RoomPositionText.IsStale(old, Now));
            StringAssert.StartsWith("Last heard 5 min ago", RoomPositionText.Detail(old, Workshop, Now));
        }

        [Test]
        public void AStillToolWrittenOnceAMinuteIsNotStale()
        {
            Assert.IsFalse(RoomPositionText.IsStale(At(1f, 1f, 0.8f, Now.AddSeconds(-65)), Now));
        }

        [Test]
        public void APendingWriteHasNoTimeAndCountsAsStale()
        {
            Assert.IsTrue(RoomPositionText.IsStale(At(1f, 1f, 0.8f, null), Now));
            Assert.AreEqual("unknown", RoomPositionText.Ago(null, Now));
        }

        [Test]
        public void AgeRoundsToTheNearestUnit()
        {
            Assert.AreEqual("just now", RoomPositionText.Ago(Now.AddSeconds(-9), Now));
            Assert.AreEqual("59 s ago", RoomPositionText.Ago(Now.AddSeconds(-59), Now));
            Assert.AreEqual("3 min ago", RoomPositionText.Ago(Now.AddSeconds(-170), Now));
            Assert.AreEqual("2 h ago", RoomPositionText.Ago(Now.AddMinutes(-110), Now));
            // Halves round up, as in the dashboard.
            Assert.AreEqual("3 min ago", RoomPositionText.Ago(Now.AddSeconds(-150), Now));
        }

        [Test]
        public void ARoughFixIsSaidToTheHalfMetre()
        {
            Assert.AreEqual("About 1.0 m from the left wall, 6.5 m in from the door",
                RoomPositionText.Where(At(1.07f, 6.45f, 0.5f, Now), Workshop));
        }

        [Test]
        public void AnOldFixIsTheLastSeenSpot()
        {
            Assert.AreEqual("Last seen about 1.2 m from the left wall, 1.6 m in from the door",
                RoomPositionText.Where(At(1.2f, 1.6f, 0.8f, Now), Workshop, stale: true));
            Assert.AreEqual("Last seen somewhere in Workshop", RoomPositionText.Where(At(1f, 1f, 0.1f, Now), Workshop, stale: true));
        }

        [Test]
        public void AVagueFixDoesNotSayItTwice()
        {
            Assert.AreEqual("Workshop · 3 receivers · just now",
                RoomPositionText.Detail(new ToolPosition("b", "workshop", 1f, 1f, 0.1f, 3, Now), Workshop, Now));
        }

        [Test]
        public void WithoutAPlanTheRoomIdStandsInAndNoConfidenceIsClaimed()
        {
            var noRoomId = new ToolPosition("b", null, 1f, 1f, 0.9f, 4, Now);
            Assert.AreEqual("Somewhere in the room", RoomPositionText.Where(noRoomId, null));
            Assert.AreEqual("the room · 4 receivers · just now", RoomPositionText.Detail(noRoomId, null, Now));
        }

        [Test]
        public void OfflineTheOldTimeIsThePhonesDoing()
        {
            StringAssert.StartsWith("The phone is offline", RoomPositionText.Detail(At(1f, 1f, 0.8f, Now.AddMinutes(-5)), Workshop, Now, offline: true));
            StringAssert.StartsWith("The phone is offline", RoomPositionText.Detail(null, Workshop, Now, offline: true));
        }

        [Test]
        public void ThePersonIsToldHowFarTheToolIs()
        {
            var tool = At(1.5f, 1.4f, 0.9f, Now);
            var me = new ToolPosition("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:7", "workshop", 1.5f, 4.4f, 0.9f, 4, Now);
            Assert.AreEqual("You're about 3.0 m from it.", RoomPositionText.YouAre(me, tool, Now));
            var rough = new ToolPosition("b", "workshop", 1.5f, 4.6f, 0.5f, 4, Now);
            Assert.AreEqual("You're about 3.0 m from it.", RoomPositionText.YouAre(rough, tool, Now));
            var close = new ToolPosition("b", "workshop", 2.2f, 2.0f, 0.9f, 4, Now);
            StringAssert.StartsWith("You're right by it", RoomPositionText.YouAre(close, tool, Now));
        }

        [Test]
        public void ThePersonIsToldWhenTheLineCantBeDrawn()
        {
            var tool = At(1.5f, 1.4f, 0.9f, Now);
            StringAssert.StartsWith("You're not on the map yet", RoomPositionText.YouAre(null, tool, Now));
            StringAssert.StartsWith("You were last placed 5 min ago", RoomPositionText.YouAre(new ToolPosition("b", "workshop", 1f, 1f, 0.9f, 4, Now.AddMinutes(-5)), tool, Now));
            StringAssert.StartsWith("You're somewhere in the room", RoomPositionText.YouAre(new ToolPosition("b", "workshop", 1f, 1f, 0.1f, 4, Now), tool, Now));
            StringAssert.StartsWith("You're on the map; the tool isn't placed", RoomPositionText.YouAre(new ToolPosition("b", "workshop", 1f, 1f, 0.9f, 4, Now), null, Now));
            StringAssert.StartsWith("You're on the map; the receivers can't say where in the room the tool is", RoomPositionText.YouAre(new ToolPosition("b", "workshop", 1f, 1f, 0.9f, 4, Now), new ToolPosition("t", "workshop", 2f, 2f, 0.2f, 4, Now), Now));
            StringAssert.StartsWith("You're in another room", RoomPositionText.YouAre(new ToolPosition("b", "yard", 1f, 1f, 0.9f, 4, Now), tool, Now));
        }

        [Test]
        public void NoPositionSaysTheReceiversHaventHeardIt()
        {
            Assert.AreEqual("Not placed by the receivers yet", RoomPositionText.Where(null, Workshop));
            StringAssert.StartsWith("The receivers haven't heard", RoomPositionText.Detail(null, Workshop, Now));
        }
    }
}
