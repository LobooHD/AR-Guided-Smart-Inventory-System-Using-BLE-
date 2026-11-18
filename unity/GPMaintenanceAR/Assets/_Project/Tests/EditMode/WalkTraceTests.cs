using System;
using System.Globalization;
using System.IO;
using System.Threading;
using GP.Core.Ar;
using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class WalkTraceTests
    {
        [Test]
        public void EachKindOfLineIsWrittenTheSameOnEveryPhone()
        {
            var before = Thread.CurrentThread.CurrentCulture;
            // A phone set to German writes 1,5 for one and a half; the trace must not.
            Thread.CurrentThread.CurrentCulture = new CultureInfo("de-DE");
            try
            {
                var text = new StringWriter();
                var trace = new WalkTraceWriter(text);
                trace.Event(1.5, "lost");
                trace.Pose(2.25, new FloorPoint(1.5, -0.25), new FloorPoint(0, 1));
                trace.Tool(3, new ToolPosition("b", "work,shop", 1.5f, 2.5f, 0.75f, 4, null), double.NaN);
                trace.Tool(3.5, new ToolPosition("b", "store", 1.5f, 2.5f, 0.75f, 4, null), 12.5);
                trace.Solved(4, 6.25, 40, null);
                trace.Solved(4.25, 6.5, 41, new AlignmentEstimate(new RoomAlignment(0.5, 1.5, -2.5), 12, 3, 0.8, 0.25, 0.4, new FloorPoint(0, 0)));
                trace.Document(4.5, new PhoneTrack(new[]
                {
                    new TrackFit(1000.5, 1.25, 2.5, 0.5),
                    new TrackFit(2000, 1.5, 2.5, 0.75, new[] { new BoardHeard("r1", -60.5, 300), new BoardHeard("r2", -71, 0) }),
                }, 2000, "run-1", 4000, true));
                trace.Reading(5, -63, 2);
                trace.Tool(6, null, 0);
                trace.Document(6, null);
                Assert.AreEqual(string.Join(Environment.NewLine,
                    "shelfinder-walk,1",
                    "E,1.5,lost",
                    "P,2.25,1.5,-0.25,0,1",
                    "T,3,1.5,2.5,0.75,4,work_shop,",
                    "T,3.5,1.5,2.5,0.75,4,store,12.5",
                    "S,4,6.25,40",
                    "S,4.25,6.5,41,0.5,1.5,-2.5,0.25",
                    "D,4.5,2000,4000,1,run-1",
                    "F,1000.5,1.25,2.5,0.5",
                    "F,2000,1.5,2.5,0.75,r1,-60.5,300,r2,-71,0",
                    "R,5,-63,2",
                    string.Empty), text.ToString());
            }
            finally
            {
                Thread.CurrentThread.CurrentCulture = before;
            }
        }

        [Test]
        public void ATraceThatCannotBeWrittenStopsQuietly()
        {
            var text = new StringWriter();
            var trace = new WalkTraceWriter(text);
            text.Dispose();
            Assert.DoesNotThrow(() => trace.Event(1, "lost"));
            Assert.DoesNotThrow(() => trace.Pose(2, new FloorPoint(0, 0), new FloorPoint(0, 1)));
        }

        [Test]
        public void ARecordedSearchPlaysBackToTheSameLineUp()
        {
            var sim = new WalkSimulation(5) { Truth = new RoomAlignment(-0.6, 2.0, 1.0) }
                .From(0.8, 0.8).WalkTo(0.8, 5.6).WalkTo(3.1, 5.6).WalkTo(3.1, 0.8).WalkTo(0.8, 0.8).WalkTo(0.8, 5.6).WalkTo(3.1, 5.6)
                .WalkTo(3.1, 0.8).WalkTo(0.8, 0.8).WalkTo(0.8, 5.6);
            var rig = new ArFinderRig();
            rig.PlaceTool(2.6, 4.8);
            rig.Walk(sim, 10);
            // A jump of the camera in the middle, there and back: the replay has to forget where
            // the search did.
            var here = sim.Truth.ToSession(sim.PositionAt(10));
            rig.Frame(here.X + 6, here.Z, afterSeconds: 0.01);
            rig.Walk(sim, 40);
            Assert.IsTrue(rig.State.HasPin);
            Assert.That(rig.Trace.ToString(), Does.Contain(",forget"));

            var replayed = new WalkAligner();
            var lines = WalkTraceReader.Replay(new StringReader(rig.Trace.ToString()), replayed);
            Assert.Greater(lines, 300);
            Assert.NotNull(replayed.Current);
            var pin = replayed.Current.Alignment.ToSession(new FloorPoint(2.6, 4.8));
            // Rounded to a tenth of a millimetre on the way through the file.
            Assert.Less(pin.DistanceTo(rig.State.Pin), 0.02);
        }

        [Test]
        public void SomethingThatIsNotATraceIsRefused()
        {
            Assert.Throws<FormatException>(() => WalkTraceReader.Replay(new StringReader("hello\nP,1,2,3,4,5"), new WalkAligner()));
        }
    }
}
