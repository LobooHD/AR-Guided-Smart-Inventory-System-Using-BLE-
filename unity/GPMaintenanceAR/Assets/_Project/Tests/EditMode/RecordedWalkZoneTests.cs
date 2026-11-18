using System.Linq;
using GP.Core.Ar;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>The recorded searches against the pin's circle (ADR 0009): does it hold the tool.</summary>
    public partial class RecordedWalkTests
    {
        [Test]
        public void TheSmallestCircleHoldsTheToolInMostLooksOfTheSearchesThatReachedIt()
        {
            // What ZoneMetres was set from (the first three; the shares are in the research note,
            // "The zone") and the first search walked with it, kept so that a smaller circle has
            // to answer to them.
            var inside = 0;
            var looks = 0;
            foreach (var name in new[] { SecondSearch, SearchOnTheRightMap, SearchThatLandedBesideTheTool, FirstSearchWithTheZone })
            {
                var pinned = Play(name).Where(s => s.Touched.HasValue).SelectMany(s => s.PinnedBeforeTheTouch.Select(l => l.Pin.DistanceTo(s.Touched.Value))).ToList();
                Assert.Greater(pinned.Count, 5, name);
                Assert.GreaterOrEqual(pinned.Count(off => off <= ArFinderTuning.ZoneMetres), pinned.Count / 2, name);
                inside += pinned.Count(off => off <= ArFinderTuning.ZoneMetres);
                looks += pinned.Count;
            }
            Assert.GreaterOrEqual(inside, looks * 8 / 10);
        }

        [Test]
        public void TheSearchThatLandedBesideTheToolIsNoWorseThanItWas()
        {
            // Not good, and not hidden: one camera map, a line-up that called itself good to
            // 0.4 m, and the pin 1.4 to 2.2 m from the tool from the moment it went up. Nothing
            // tried on the radio's side brought it nearer (research note, "Sixth room test"),
            // so the circle is drawn to hold it. Kept so that a change which makes it worse shows.
            var stretch = Play(SearchThatLandedBesideTheTool).Single();
            var off = stretch.PinnedBeforeTheTouch.Select(l => l.Pin.DistanceTo(stretch.Touched.Value)).ToList();
            Assert.Greater(off.Count, 40);
            Assert.Less(off.Max(), 2.3);
            Assert.Less(stretch.Looks.First(l => l.WentUp).At - stretch.From, 30);
        }

        [Test]
        public void InTheFirstSearchWithTheZoneTheToolIsInsideTheCircleFromTheStart()
        {
            var stretch = Play(FirstSearchWithTheZone).Single();
            var first = stretch.Looks.First(l => l.WentUp);
            // In the room the pin took 23 s (a pin next to the user had to be likely within 0.8 m); with 1.2 m, 14 s.
            Assert.Less(first.At - stretch.From, 16);
            var off = stretch.PinnedBeforeTheTouch.Select(l => l.Pin.DistanceTo(stretch.Touched.Value)).ToList();
            Assert.Greater(off.Count, 5);
            Assert.Less(off.Max(), 1.3);
        }
    }
}
