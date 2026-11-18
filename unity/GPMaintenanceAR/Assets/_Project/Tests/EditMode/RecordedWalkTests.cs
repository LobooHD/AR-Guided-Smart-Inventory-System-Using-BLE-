using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.CompilerServices;
using GP.Core.Ar;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>
    /// The searches recorded in the home room (Walks/), played through the alignment and the
    /// pin's rule again. The pin is looked at once per document here; the app looks several times
    /// a second, with the same rule.
    ///
    /// Until 18 November 16:15 the home room's map was drawn mirrored (r1 and r2 the other way
    /// round from the real wall), which no turn of the room can make up for. The recordings from
    /// before then are kept as they were written and played with x turned round, as the room is
    /// drawn now: the service's fits are the same either way but for that.
    /// </summary>
    public class RecordedWalkTests
    {
        private sealed class Look
        {
            public double At, Away;
            public bool Up, WentUp;
            public FloorPoint Pin, Camera;
        }

        /// <summary>One stretch of a search on one camera map, from its first pose to the next "forget".</summary>
        private sealed class Stretch
        {
            public double From, Until = double.PositiveInfinity;
            public readonly List<Look> Looks = new List<Look>();

            /// <summary>Where the phone was held against the tool in this stretch: where the tool really is.</summary>
            public FloorPoint? Touched;
            public double TouchedAt = double.PositiveInfinity;

            /// <summary>The looks with a pin the receivers placed: from the touch on, the app's pin is the touched spot.</summary>
            public IEnumerable<Look> PinnedBeforeTheTouch => Looks.Where(l => l.Up && l.At < TouchedAt);
        }

        private const double HomeRoomWidth = 3.89;

        private static string Read(string name, bool asDrawnThen = false, [CallerFilePath] string here = null)
        {
            var text = File.ReadAllText(Path.Combine(Path.GetDirectoryName(here), "Walks", name));
            if (asDrawnThen || !RecordedOnTheMirroredMap.Contains(name)) return text;
            var lines = text.Split('\n');
            for (var i = 0; i < lines.Length; i++)
            {
                if (!lines[i].StartsWith("F,", StringComparison.Ordinal) && !lines[i].StartsWith("T,", StringComparison.Ordinal)) continue;
                var f = lines[i].Split(',');
                f[2] = (HomeRoomWidth - Num(f[2])).ToString("0.##", CultureInfo.InvariantCulture);
                lines[i] = string.Join(",", f);
            }
            return string.Join("\n", lines);
        }

        private static List<Stretch> Play(string name)
        {
            var text = Read(name);
            var stretches = new List<Stretch>();
            FloorPoint? last = null;
            foreach (var line in text.Split('\n'))
            {
                var f = line.TrimEnd('\r').Split(',');
                if (f[0] == "P")
                {
                    last = new FloorPoint(Num(f[2]), Num(f[3]));
                    if (stretches.Count == 0 || !double.IsPositiveInfinity(stretches[stretches.Count - 1].Until)) stretches.Add(new Stretch { From = Num(f[1]) });
                }
                else if (f[0] == "E" && f[2] == "forget" && stretches.Count > 0) stretches[stretches.Count - 1].Until = Num(f[1]);
                else if (f[0] == "E" && f[2] == "shown Found None" && stretches.Count > 0 && !stretches[stretches.Count - 1].Touched.HasValue)
                {
                    stretches[stretches.Count - 1].Touched = last;
                    stretches[stretches.Count - 1].TouchedAt = Num(f[1]);
                }
            }

            var aligner = new WalkAligner();
            var up = false;
            WalkTraceReader.Replay(new StringReader(text), aligner, (at, camera, tool) =>
            {
                // As PinPlacer does it, without the touched spot: that one is what the pin is held against here.
                var estimate = aligner.Current;
                if (estimate == null)
                {
                    up = false;
                    return;
                }
                if (!tool.HasValue || !camera.HasValue) return;
                var pin = estimate.Alignment.ToSession(tool.Value);
                var away = camera.Value.DistanceTo(pin);
                var was = up;
                up = ToolPin.Stands(up, estimate.SigmaAt(tool.Value), away);
                stretches.Last(s => s.From <= at).Looks.Add(new Look { At = at, Away = away, Up = up, WentUp = up && !was, Pin = pin, Camera = camera.Value });
            });
            return stretches;
        }

        private static double Num(string text) => double.Parse(text, NumberStyles.Float, CultureInfo.InvariantCulture);

        private const string FirstSearch = "home-room-2026-11-17-1959.csv";

        /// <summary>The phone was held against the tool twice, once before and once after the camera's map moved.</summary>
        private const string SecondSearch = "home-room-2026-11-17-2028.csv";

        /// <summary>No search: a stand under r2 and one under r1, 2.5 m apart, and two more 3.3 to 3.7 m into the room.</summary>
        private const string MeasuringWalk = "home-room-2026-11-18-1554.csv";

        /// <summary>The first search on the map drawn the right way round: a walk along the r1/r2 wall, then to the tool.</summary>
        private const string SearchOnTheRightMap = "home-room-2026-11-18-1652.csv";

        /// <summary>The second search on the right map: the pin stood beside the tool, 1.4 to 2.2 m off, and the user on the pin for two minutes.</summary>
        private const string SearchThatLandedBesideTheTool = "home-room-2026-11-18-1732.csv";

        private static readonly string[] RecordedOnTheMirroredMap = { FirstSearch, SecondSearch, MeasuringWalk };

        [Test]
        public void OnTheRightMapAPinGoesUpWithinHalfAMinuteAndWithinAMetreOfTheTool()
        {
            var stretch = Play(SearchOnTheRightMap).Single();
            var first = stretch.Looks.First(l => l.WentUp);
            // At a half of the way (the rule before) it took 56 s; the user was 2.3 m from the tool and waiting.
            Assert.Less(first.At - stretch.From, 30);
            Assert.Greater(first.Away, ArFinderTuning.ZoneMetres);
            Assert.Less(first.Pin.DistanceTo(stretch.Touched.Value), 1.0);
        }

        [Test]
        public void OnTheRightMapThePinIsWithinAStepOnceTheUserIsAtTheTool()
        {
            var stretch = Play(SearchOnTheRightMap).Single();
            var atTheTool = stretch.Looks.Where(l => l.Up && l.Camera.DistanceTo(stretch.Touched.Value) < 1.0).ToList();
            Assert.Greater(atTheTool.Count, 10);
            foreach (var look in atTheTool) Assert.Less(look.Pin.DistanceTo(stretch.Touched.Value), 0.7, $"at {look.At:0.0}");
        }

        [Test]
        public void ARoomDrawnMirroredCannotBeLinedUp()
        {
            // Where the camera stood under each board, in its own frame, before its map jumped.
            var underR1 = new FloorPoint(3.82, 3.10);
            var underR2 = new FloorPoint(5.76, 1.47);
            const double jumpedAt = 2193.8;

            AlignmentEstimate LineUp(bool asDrawnThen)
            {
                var aligner = new WalkAligner();
                AlignmentEstimate last = null;
                WalkTraceReader.Replay(new StringReader(Read(MeasuringWalk, asDrawnThen)), aligner, (at, camera, tool) =>
                {
                    if (at < jumpedAt && aligner.Current != null) last = aligner.Current;
                });
                return last;
            }

            var then = LineUp(asDrawnThen: true).Alignment;
            Assert.Greater(then.ToSession(new FloorPoint(0.30, 0)).DistanceTo(underR1), 4.0, "r1 as the map had it");

            var now = LineUp(asDrawnThen: false).Alignment;
            Assert.Less(now.ToSession(new FloorPoint(HomeRoomWidth - 0.30, 0)).DistanceTo(underR1), 1.0, "r1");
            Assert.Less(now.ToSession(new FloorPoint(HomeRoomWidth - 3.34, 0)).DistanceTo(underR2), 1.0, "r2");
        }

        [Test]
        public void EveryStretchOfARecordedSearchGetsAPinWithinHalfAMinuteOrSo()
        {
            foreach (var stretch in Play(FirstSearch).Concat(Play(SecondSearch)).Concat(Play(SearchOnTheRightMap)))
            {
                var first = stretch.Looks.FirstOrDefault(l => l.WentUp);
                Assert.NotNull(first, $"no pin in the stretch from {stretch.From:0}");
                Assert.Less(first.At - stretch.From, 35, $"the stretch from {stretch.From:0}");
            }
        }

        [Test]
        public void NextToTheUserAPinOnlyGoesUpWithinAStepOfTheTool()
        {
            var nextToTheUser = 0;
            foreach (var stretch in Play(SecondSearch))
                foreach (var look in stretch.Looks.Where(l => l.WentUp && l.Away < ArFinderTuning.ZoneMetres))
                {
                    nextToTheUser++;
                    Assert.Less(look.Pin.DistanceTo(stretch.Touched.Value), 0.5, $"at {look.At:0.0}");
                }
            Assert.Greater(nextToTheUser, 0);
        }

        [Test]
        public void InTheSecondSearchThePinAtTheToolIsNoWorseThanItWas()
        {
            // Not good, and not hidden. Played on the room as it is drawn now, the first stretch
            // has the pin up to 1.2 m off with the user at the tool, and the second (47 s after
            // the camera's map moved, pacing within a metre of the tool) up to 2.5 m, where the
            // line-up says 0.8 m. Kept so that a change which makes either worse shows.
            var stretches = Play(SecondSearch);
            double Worst(Stretch stretch) => stretch.Looks
                .Where(l => l.Up && l.Camera.DistanceTo(stretch.Touched.Value) < 1.0)
                .Max(l => l.Pin.DistanceTo(stretch.Touched.Value));
            Assert.AreEqual(2, stretches.Count);
            Assert.Less(Worst(stretches[0]), 1.3);
            Assert.Less(Worst(stretches[1]), 2.7);
        }

        [Test]
        public void TheSmallestCircleHoldsTheToolInMostLooksOfTheSearchesThatReachedIt()
        {
            // What ZoneMetres was set from, kept so that a smaller circle has to answer to the
            // same recordings: 56 %, all and 87 % of the looks search by search, 85 % together.
            var inside = 0;
            var looks = 0;
            foreach (var name in new[] { SecondSearch, SearchOnTheRightMap, SearchThatLandedBesideTheTool })
            {
                var pinned = Play(name).Where(s => s.Touched.HasValue).SelectMany(s => s.PinnedBeforeTheTouch.Select(l => l.Pin.DistanceTo(s.Touched.Value))).ToList();
                Assert.Greater(pinned.Count, 15, name);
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
        public void WithoutATouchThePinGoesUpNearWhereItEnds()
        {
            // Nobody touched the tool in the first search, so the pin is held against where it
            // stood at the end, which is not where the tool was: this only says the pin doesn't
            // go up and then walk off.
            var stretch = Play(FirstSearch).Single();
            var end = stretch.Looks[stretch.Looks.Count - 1].Pin;
            Assert.Less(stretch.Looks.First(l => l.WentUp).Pin.DistanceTo(end), 1.2);
        }
    }
}
