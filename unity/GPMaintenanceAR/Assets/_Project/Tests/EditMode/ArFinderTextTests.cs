using System;
using GP.Core.Ar;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public partial class ArFinderTextTests
    {
        private static readonly ArFinderIssue[] LiningUpIssues =
        {
            ArFinderIssue.Walk, ArFinderIssue.WaitingForReceivers, ArFinderIssue.PhoneCannotBroadcast, ArFinderIssue.CameraLost,
        };

        private static readonly ArFinderIssue[] NoPinIssues =
        {
            ArFinderIssue.ToolNotPlaced, ArFinderIssue.ToolStale, ArFinderIssue.ToolVague, ArFinderIssue.ToolInOtherRoom, ArFinderIssue.CannotRead,
        };

        [Test]
        public void EveryStateTheViewCanBeInHasSomethingToSay()
        {
            foreach (ArFinderStatus status in Enum.GetValues(typeof(ArFinderStatus)))
            {
                if (status == ArFinderStatus.Off) continue;
                var issues = status == ArFinderStatus.LiningUp ? LiningUpIssues
                    : status == ArFinderStatus.NoPin ? NoPinIssues : new[] { ArFinderIssue.None };
                foreach (var issue in issues)
                {
                    var state = new ArFinderState(status, issue, distanceMetres: 3.2);
                    Assert.IsNotEmpty(ArFinderText.Headline(state), $"{status} {issue}");
                    Assert.IsNotEmpty(ArFinderText.Detail(state), $"{status} {issue}");
                }
            }
            Assert.IsEmpty(ArFinderText.Headline(ArFinderState.Off));
        }

        [Test]
        public void EachReasonHasItsOwnWords()
        {
            var seen = new System.Collections.Generic.HashSet<string>();
            foreach (var issue in LiningUpIssues) Assert.IsTrue(seen.Add(ArFinderText.Detail(new ArFinderState(ArFinderStatus.LiningUp, issue))), issue.ToString());
            foreach (var issue in NoPinIssues) Assert.IsTrue(seen.Add(ArFinderText.Detail(new ArFinderState(ArFinderStatus.NoPin, issue))), issue.ToString());
        }

        // Salem's standard: the worker walks, and is never told to stand still or turn round on the spot.
        [Test]
        public void NothingTellsTheUserHowToStandTurnOrAimThePhone()
        {
            foreach (ArFinderStatus status in Enum.GetValues(typeof(ArFinderStatus)))
            {
                foreach (ArFinderIssue issue in Enum.GetValues(typeof(ArFinderIssue)))
                {
                    var state = new ArFinderState(status, issue, hasPin: true, bearingDegrees: 90, distanceMetres: 2);
                    var all = (ArFinderText.Headline(state) + " " + ArFinderText.Detail(state) + " " + ArFinderText.SideHint(state)).ToLowerInvariant();
                    foreach (var banned in new[] { "stand still", "turn around", "turn round", "360", "spin", "scan the", "tap", "marker", "point the", "aim" })
                        Assert.That(all, Does.Not.Contain(banned), $"{status} {issue}");
                }
            }
        }

        [TestCase(0.1, "About 0.5 m to the circle")]
        [TestCase(1.2, "About 1 m to the circle")]
        [TestCase(1.25, "About 1.5 m to the circle")]
        [TestCase(3.8, "About 4 m to the circle")]
        [TestCase(12.4, "About 12.5 m to the circle")]
        public void TheDistanceIsToTheHalfMetre(double metres, string expected)
        {
            Assert.AreEqual(expected, ArFinderText.Headline(new ArFinderState(ArFinderStatus.Guiding, ArFinderIssue.None, hasPin: true, distanceMetres: metres)));
        }

        [Test]
        public void TheOtherRoomIsNamedWhenItIsKnown()
        {
            var named = new ArFinderState(ArFinderStatus.NoPin, ArFinderIssue.ToolInOtherRoom, roomName: "Store room");
            Assert.That(ArFinderText.Detail(named), Does.Contain("Store room"));
            Assert.That(ArFinderText.Detail(new ArFinderState(ArFinderStatus.NoPin, ArFinderIssue.ToolInOtherRoom)), Does.Contain("another room"));
        }

        [TestCase(10, null)]
        [TestCase(-25, null)]
        [TestCase(40, "The circle is to your right")]
        [TestCase(-130, "The circle is to your left")]
        [TestCase(-170, "The circle is behind you")]
        [TestCase(180, "The circle is behind you")]
        [TestCase(double.NaN, null)]
        public void TheCirclesSideIsSaidOnlyWhenItIsOutOfView(double bearing, string expected)
        {
            Assert.AreEqual(expected, ArFinderText.SideHint(new ArFinderState(ArFinderStatus.Guiding, ArFinderIssue.None, hasPin: true, bearingDegrees: bearing)));
        }

        [Test]
        public void NoSideIsSaidWithoutAPinOrOnceThePinNoLongerLeads()
        {
            Assert.IsNull(ArFinderText.SideHint(new ArFinderState(ArFinderStatus.Close, ArFinderIssue.None, hasPin: true, bearingDegrees: 90, inCircle: true)));
            Assert.IsNull(ArFinderText.SideHint(new ArFinderState(ArFinderStatus.LiningUp, ArFinderIssue.Walk, bearingDegrees: 90)));
            Assert.IsNull(ArFinderText.SideHint(new ArFinderState(ArFinderStatus.Guiding, ArFinderIssue.None, hasPin: true)));
            Assert.IsNull(ArFinderText.SideHint(new ArFinderState(ArFinderStatus.Found, ArFinderIssue.None, hasPin: true, bearingDegrees: 90)));
        }

        [Test]
        public void TheDistanceIsToTheCirclesLineNotItsMiddle()
        {
            var state = new ArFinderState(ArFinderStatus.Guiding, ArFinderIssue.None, hasPin: true, pinRadiusMetres: 2, distanceMetres: 5.1);
            Assert.AreEqual("About 3 m to the circle", ArFinderText.Headline(state));
        }

        // The pin was up to 2.5 m from the tool in the recorded searches: nothing says the tool "is" anywhere.
        [Test]
        public void WhereTheToolIsIsOnlyEverSaidAsMostLikely()
        {
            foreach (var status in new[] { ArFinderStatus.Guiding, ArFinderStatus.Close })
            {
                var detail = ArFinderText.Detail(new ArFinderState(status, ArFinderIssue.None, hasPin: true, heard: true, inCircle: true, loud: true));
                Assert.That(detail, Does.Contain("most likely"), status.ToString());
            }
            // And the arrow inside the circle is called what it is.
            var led = new ArFinderState(ArFinderStatus.Close, ArFinderIssue.None, hasPin: true, inCircle: true, arrowLeads: true);
            Assert.That(ArFinderText.Detail(led), Does.Contain("most likely").And.Contain("best guess"));
        }

        // Metres from the signal were wrong by a factor of two in the room: the meter says only what held.
        [Test]
        public void TheMeterSpeaksInLevelsAndNeverInMetres()
        {
            Assert.AreEqual("Not heard", ArFinderText.Signal(new ArFinderState(ArFinderStatus.Guiding, ArFinderIssue.None, hasPin: true)));
            Assert.AreEqual("Weak", ArFinderText.Signal(new ArFinderState(ArFinderStatus.Guiding, ArFinderIssue.None, hasPin: true, heard: true)));
            Assert.AreEqual("Strong: within a few steps", ArFinderText.Signal(new ArFinderState(ArFinderStatus.Close, ArFinderIssue.None, hasPin: true, heard: true, loud: true)));
            Assert.AreEqual("Right here", ArFinderText.Signal(new ArFinderState(ArFinderStatus.Found, ArFinderIssue.None, heard: true, loud: true)));
            // A beacon that fell silent a moment ago is not heard, whatever it last said.
            Assert.AreEqual("Not heard", ArFinderText.Signal(new ArFinderState(ArFinderStatus.Close, ArFinderIssue.None, hasPin: true, loud: true)));
        }
    }
}
