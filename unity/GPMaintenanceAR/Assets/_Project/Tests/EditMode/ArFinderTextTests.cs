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

        [TestCase(0.1, "About 0.5 m")]
        [TestCase(1.2, "About 1 m")]
        [TestCase(1.25, "About 1.5 m")]
        [TestCase(3.8, "About 4 m")]
        [TestCase(12.4, "About 12.5 m")]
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
        [TestCase(40, "The pin is to your right")]
        [TestCase(-130, "The pin is to your left")]
        [TestCase(-170, "The pin is behind you")]
        [TestCase(180, "The pin is behind you")]
        [TestCase(double.NaN, null)]
        public void ThePinsSideIsSaidOnlyWhenItIsOutOfView(double bearing, string expected)
        {
            Assert.AreEqual(expected, ArFinderText.SideHint(new ArFinderState(ArFinderStatus.Guiding, ArFinderIssue.None, hasPin: true, bearingDegrees: bearing)));
        }

        [Test]
        public void NoSideIsSaidWithoutAPinOrOnceTheToolIsReached()
        {
            Assert.IsNull(ArFinderText.SideHint(new ArFinderState(ArFinderStatus.LiningUp, ArFinderIssue.Walk, bearingDegrees: 90)));
            Assert.IsNull(ArFinderText.SideHint(new ArFinderState(ArFinderStatus.Guiding, ArFinderIssue.None, hasPin: true)));
            Assert.IsNull(ArFinderText.SideHint(new ArFinderState(ArFinderStatus.Found, ArFinderIssue.None, hasPin: true, bearingDegrees: 90)));
        }
    }
}
