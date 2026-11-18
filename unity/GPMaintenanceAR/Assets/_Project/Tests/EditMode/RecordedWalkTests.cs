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
        }

        private static List<Stretch> Play(string name, [CallerFilePath] string here = null)
        {
            var text = File.ReadAllText(Path.Combine(Path.GetDirectoryName(here), "Walks", name));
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
                else if (f[0] == "E" && f[2] == "shown Found None" && stretches.Count > 0) stretches[stretches.Count - 1].Touched = last;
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

        [Test]
        public void EveryStretchOfARecordedSearchGetsAPinWithinHalfAMinuteOrSo()
        {
            foreach (var stretch in Play(FirstSearch).Concat(Play(SecondSearch)))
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
                foreach (var look in stretch.Looks.Where(l => l.WentUp && l.Away < ArFinderTuning.CloseUntilMetres))
                {
                    nextToTheUser++;
                    Assert.Less(look.Pin.DistanceTo(stretch.Touched.Value), 0.5, $"at {look.At:0.0}");
                }
            // The rule this replaced (2.5 m, wherever the user stood) let one up 1.2 m off here.
            Assert.Greater(nextToTheUser, 0);
        }

        [Test]
        public void StandingAtTheToolThePinIsNeverAMetreFromIt()
        {
            var atTheTool = 0;
            foreach (var stretch in Play(SecondSearch))
                foreach (var look in stretch.Looks.Where(l => l.Up && l.Camera.DistanceTo(stretch.Touched.Value) < 1.0))
                {
                    atTheTool++;
                    Assert.Less(look.Pin.DistanceTo(stretch.Touched.Value), 1.0, $"at {look.At:0.0}");
                }
            Assert.Greater(atTheTool, 10);
        }

        [Test]
        public void APinLetUpFromAcrossTheRoomStillShowsTheWay()
        {
            // After the map moved the user stood 2.5 m from the tool when the pin came back.
            var stretch = Play(SecondSearch)[1];
            var first = stretch.Looks.First(l => l.WentUp);
            var tool = stretch.Touched.Value;
            Assert.Greater(first.Camera.DistanceTo(tool), ArFinderTuning.CloseUntilMetres);
            var toPin = Math.Atan2(first.Pin.X - first.Camera.X, first.Pin.Z - first.Camera.Z);
            var toTool = Math.Atan2(tool.X - first.Camera.X, tool.Z - first.Camera.Z);
            var off = Math.Abs(Math.IEEERemainder(toPin - toTool, 2 * Math.PI)) * 180 / Math.PI;
            Assert.Less(off, 30);
        }

        [Test]
        public void WithoutATouchThePinGoesUpNearWhereItEnds()
        {
            // Nobody touched the tool in the first search, so the pin is held against where it
            // stood at the end. Under the rule this replaced it went up 2.5 m from there.
            var stretch = Play(FirstSearch).Single();
            var end = stretch.Looks[stretch.Looks.Count - 1].Pin;
            Assert.Less(stretch.Looks.First(l => l.WentUp).Pin.DistanceTo(end), 1.2);
        }
    }
}
