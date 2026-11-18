using System;
using System.Globalization;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading;
using GP.Core.Ar;
using GP.Core.Domain;
using GP.Core.Navigation;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>The trace of a whole search: complete, the same on any phone, and safe when the stream isn't.</summary>
    public class WalkTraceSearchTests
    {
        private static ArFinderRig SearchRecordedUnder(string culture, out WalkSimulation sim)
        {
            var before = Thread.CurrentThread.CurrentCulture;
            Thread.CurrentThread.CurrentCulture = new CultureInfo(culture);
            try
            {
                sim = ArFinderRig.AroundTheRoom(7);
                var rig = new ArFinderRig();
                rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
                rig.Hear(BeaconProximity.Near, -72);
                rig.Walk(sim, 35);
                return rig;
            }
            finally
            {
                Thread.CurrentThread.CurrentCulture = before;
            }
        }

        // How long each solve took is the one thing in a trace that differs from run to run.
        private static string WithoutSolveTimes(string trace) => Regex.Replace(trace, @"(?m)^(S,[^,]*),[^,]*", "$1");

        [TestCase("de-DE")]
        [TestCase("ar-SA")]
        [TestCase("fr-FR")]
        public void TheTraceAndItsReplayAreTheSameInAnyLanguage(string culture)
        {
            var reference = SearchRecordedUnder("en-US", out _);
            var rig = SearchRecordedUnder(culture, out _);
            Assert.AreEqual(WithoutSolveTimes(reference.Trace.ToString()), WithoutSolveTimes(rig.Trace.ToString()), "the trace differs by culture");
            Assert.That(rig.State.Pin.X, Is.EqualTo(reference.State.Pin.X).Within(1e-9), "the pin differs by culture");

            var before = Thread.CurrentThread.CurrentCulture;
            Thread.CurrentThread.CurrentCulture = new CultureInfo(culture);
            try
            {
                var replayed = new WalkAligner();
                var lines = WalkTraceReader.Replay(new StringReader(rig.Trace.ToString()), replayed);
                Assert.Greater(lines, 300);
                Assert.NotNull(replayed.Current);
                var pin = replayed.Current.Alignment.ToSession(ArFinderRig.ToolSpot);
                Assert.Less(pin.DistanceTo(rig.State.Pin), 0.02);
            }
            finally
            {
                Thread.CurrentThread.CurrentCulture = before;
            }
        }

        [Test]
        public void ARealSearchLeavesEveryKindOfLineInTheTrace()
        {
            var rig = ArFinderRig.WithAPin(out _);
            rig.Hear(BeaconProximity.Immediate);
            rig.Frame(0, 0);
            foreach (var kind in new[] { "E,", "P,", "T,", "D,", "F,", "S,", "R," })
                Assert.Greater(rig.TraceLines(kind), 0, kind);
            Assert.AreEqual(WalkTraceWriter.Header, rig.Trace.ToString().Split('\n')[0].TrimEnd('\r'));
        }

        [Test]
        public void AReplayOfASearchThatLostItsCameraLinesUpLikeTheLiveOne()
        {
            // Lost for 3 s in the middle of the search: the replay has to line up like the live one after the break.
            // A second time around after the break: the walk before it counts for nothing.
            var sim = ArFinderRig.AroundTheRoom(2).WalkTo(3.1, 5.6).WalkTo(3.1, 0.8).WalkTo(0.8, 0.8).WalkTo(0.8, 5.6);
            var rig = new ArFinderRig();
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            var d = new ArFinderDriver(rig, sim) { Camera = t => new CamFrame { Tracking = !(t >= 15 && t < 18) } };
            d.Run(60);
            Assert.IsTrue(rig.State.HasPin);
            var replayed = new WalkAligner();
            WalkTraceReader.Replay(new StringReader(rig.Trace.ToString()), replayed);
            Assert.NotNull(replayed.Current);
            var pin = replayed.Current.Alignment.ToSession(ArFinderRig.ToolSpot);
            Assert.Less(pin.DistanceTo(rig.State.Pin), 0.05, "a replay of a search that lost its camera lines up differently from the live one");
        }

        [Test]
        public void AStreamThatFailsMidSearchDoesNotHurtTheSearch()
        {
            var sim = ArFinderRig.AroundTheRoom(1);
            var rig = new ArFinderRig();
            rig.PlaceTool(ArFinderRig.ToolSpot.X, ArFinderRig.ToolSpot.Z);
            rig.Walk(sim, 10);
            rig.Trace.Dispose();
            Assert.DoesNotThrow(() => rig.Walk(sim, 25));
            Assert.IsTrue(rig.State.HasPin);

            var stream = new ThrowingWriter();
            var search = new ArFinderRig();
            search.Session.Trace = new WalkTraceWriter(stream);
            stream.Break = true;
            search.PlaceTool(1, 1);
            Assert.DoesNotThrow(() => search.Walk(ArFinderRig.AroundTheRoom(1), 5));
            Assert.Less(stream.Writes, 5, "the writer kept writing to a stream that had failed");
        }

        private sealed class ThrowingWriter : StringWriter
        {
            public bool Break;
            public int Writes;
            public override void WriteLine(string value)
            {
                Writes++;
                if (Break) throw new IOException("disk full");
                base.WriteLine(value);
            }
        }

        [Test]
        public void AnyFailureOfTheStreamStopsTheTraceQuietly()
        {
            // Recording must never break a search, whatever the stream throws: a full card is an
            // IOException, storage taken away is not.
            var bad = new FaultyWriter(new UnauthorizedAccessException("revoked"));
            Assert.DoesNotThrow(() => new WalkTraceWriter(bad).Event(1, "x"));
        }

        private sealed class FaultyWriter : StringWriter
        {
            private readonly Exception _e;
            private int _n;
            public FaultyWriter(Exception e) { _e = e; }
            public override void WriteLine(string value)
            {
                if (_n++ > 0) throw _e;
                base.WriteLine(value);
            }
        }

        [Test]
        public void ATraceWithANullACommaAndANumberThatIsNotOneCanStillBeRead()
        {
            var text = new StringWriter();
            var trace = new WalkTraceWriter(text);
            trace.Event(1, null);
            trace.Event(1, "a,b\nc");
            trace.Pose(double.NaN, new FloorPoint(double.PositiveInfinity, 0), new FloorPoint(0, 1));
            trace.Tool(1, new ToolPosition("b", null, float.NaN, 1, 1, 1, null), double.NaN);
            var replayed = WalkTraceReader.Replay(new StringReader(text.ToString()), new WalkAligner());
            Assert.GreaterOrEqual(replayed, 3, "a trace with a null, a delimiter and a NaN could no longer be read");
        }
    }
}
