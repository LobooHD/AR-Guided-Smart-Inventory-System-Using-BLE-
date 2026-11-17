using System.Collections.Generic;
using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class PhoneTrackTests
    {
        private const long SentAt = 1_760_000_123_456;

        private static Dictionary<string, object> Fit(long t, double x, double z, double c) =>
            new Dictionary<string, object> { ["t"] = t, ["x"] = x, ["z"] = z, ["c"] = c };

        // As Firestore hands a document over: whole numbers as long, the rest as double, lists as List<object>.
        private static Dictionary<string, object> Document(params object[] fits) => new Dictionary<string, object>
        {
            ["room"] = "workshop",
            ["kind"] = "person",
            ["x"] = 2.2,
            ["z"] = 3L,
            ["track"] = new List<object>(fits),
            ["sentAt"] = SentAt,
        };

        [Test]
        public void ReadsTheFitsOldestFirstWithTheirTimesToTheMillisecond()
        {
            var track = PhoneTrack.Parse(Document(Fit(SentAt - 2000, 2.1, 3.0, 0.6), Fit(SentAt - 1000, 2.24, 3L, 0.7), Fit(SentAt, 2.4, 3.3, 1L)));
            Assert.NotNull(track);
            Assert.AreEqual(3, track.Fits.Count);
            Assert.AreEqual((double)SentAt, track.SentMs);
            // 1.76e12 ms differ by one in the last place kept: a float would be minutes off.
            Assert.AreEqual((double)(SentAt - 2000), track.Fits[0].LaptopMs);
            Assert.AreEqual((double)(SentAt - 1000), track.Fits[1].LaptopMs);
            Assert.AreEqual(2.24, track.Fits[1].X, 1e-12);
            Assert.AreEqual(3.0, track.Fits[1].Z, 1e-12);
            Assert.AreEqual(0.7, track.Fits[1].Confidence, 1e-12);
            Assert.AreEqual(1.0, track.Fits[2].Confidence, 1e-12);
            Assert.AreEqual("", track.Run);
            Assert.AreEqual(0, track.WindowMs);
        }

        [Test]
        public void AToolOrAnOlderServiceHasNoTrack()
        {
            Assert.IsNull(PhoneTrack.Parse(null));
            Assert.IsNull(PhoneTrack.Parse(new Dictionary<string, object> { ["x"] = 1.0, ["z"] = 2.0 }));
            var noSentAt = Document(Fit(SentAt, 1, 1, 1));
            noSentAt.Remove("sentAt");
            Assert.IsNull(PhoneTrack.Parse(noSentAt));
            var notAList = Document();
            notAList["track"] = "nope";
            Assert.IsNull(PhoneTrack.Parse(notAList));
        }

        [Test]
        public void AConfidenceThatIsNotANumberCountsAsNone()
        {
            var fit = Fit(SentAt - 1000, 1, 2, 0.5);
            fit["c"] = double.NaN;
            var track = PhoneTrack.Parse(Document(fit));
            Assert.AreEqual(1, track.Fits.Count);
            Assert.AreEqual(0.0, track.Fits[0].Confidence);
            Assert.AreEqual(0.0, new TrackFit(0, 1, 2, double.NaN).Confidence);
        }

        [Test]
        public void AnEmptyTrackIsStillATrack()
        {
            var track = PhoneTrack.Parse(Document());
            Assert.NotNull(track);
            Assert.AreEqual(0, track.Fits.Count);
        }

        [Test]
        public void TheSteadyClockIsUsedWhenTheServiceSendsOne()
        {
            var document = Document(Fit(SentAt - 3000, 1, 1, 0.5), Fit(SentAt - 1000, 1, 2, 0.5));
            document["sentSteady"] = 86_400_500.25;
            document["run"] = "k3f9";
            document["windowMs"] = 4000L;
            var track = PhoneTrack.Parse(document);
            Assert.AreEqual(86_400_500.25, track.SentMs);
            // Each fit keeps its age at the write and is placed on the steady clock.
            Assert.AreEqual(86_400_500.25 - 3000, track.Fits[0].LaptopMs, 1e-6);
            Assert.AreEqual(86_400_500.25 - 1000, track.Fits[1].LaptopMs, 1e-6);
            Assert.AreEqual("k3f9", track.Run);
            Assert.AreEqual(4000, track.WindowMs);
            Assert.IsTrue(track.Steady);
            Assert.IsFalse(PhoneTrack.Parse(Document()).Steady, "a service from before the steady clock");
        }

        [Test]
        public void HalfWrittenAndImpossibleFitsAreSkipped()
        {
            var noZ = Fit(SentAt - 1000, 1, 1, 0.5);
            noZ.Remove("z");
            var text = Fit(SentAt - 1000, 1, 1, 0.5);
            text["x"] = "1.0";
            var track = PhoneTrack.Parse(Document(
                noZ,
                text,
                "not a fit",
                Fit(SentAt + 5000, 1, 1, 0.5),      // from after the write
                Fit(SentAt - 120_000, 1, 1, 0.5),   // minutes old
                Fit(SentAt - 1000, double.NaN, 1, 0.5),
                Fit(SentAt - 500, 1.5, 2.5, 7)));   // confidence out of range is clamped, not dropped
            Assert.AreEqual(1, track.Fits.Count);
            Assert.AreEqual(1.5, track.Fits[0].X);
            Assert.AreEqual(1.0, track.Fits[0].Confidence);
        }

        [Test]
        public void ReadsWhatEachFitWasMadeFrom()
        {
            var fit = Fit(SentAt - 1000, 2, 3, 0.7);
            fit["b"] = new Dictionary<string, object>
            {
                ["r2"] = new List<object> { -80L, 5200L },
                ["r1"] = new List<object> { -71.5, 0L },
                ["r3"] = new List<object> { -75.0 },            // no age: skipped
                ["r4"] = "loud",                                 // not a pair: skipped
            };
            var track = PhoneTrack.Parse(Document(fit, Fit(SentAt, 2, 3, 0.7)));
            var boards = track.Fits[0].Boards;
            Assert.AreEqual(2, boards.Count);
            Assert.AreEqual("r1", boards[0].BoardId);
            Assert.AreEqual(-71.5, boards[0].Db);
            Assert.AreEqual(0, boards[0].AgeMs);
            Assert.AreEqual("r2", boards[1].BoardId);
            Assert.AreEqual(-80, boards[1].Db);
            Assert.AreEqual(5200, boards[1].AgeMs);
            Assert.IsNull(track.Fits[1].Boards, "a fit without the list has none, not an empty one");
        }

        [Test]
        public void FitsOutOfOrderAreSortedAndAFloodIsCut()
        {
            var fits = new List<object>();
            for (var i = 0; i < 100; i++) fits.Add(Fit(SentAt - 50_000 + ((i * 37) % 100) * 500, i, 0, 0.5));
            var track = PhoneTrack.Parse(Document(fits.ToArray()));
            Assert.AreEqual(PhoneTrack.MaxFits, track.Fits.Count);
            for (var i = 1; i < track.Fits.Count; i++) Assert.Greater(track.Fits[i].LaptopMs, track.Fits[i - 1].LaptopMs);
            Assert.AreEqual((double)(SentAt - 50_000 + 99 * 500), track.Fits[track.Fits.Count - 1].LaptopMs);
        }

        [Test]
        public void AWindowLengthThatMakesNoSenseIsLeftOut()
        {
            var document = Document();
            document["windowMs"] = 5L;
            Assert.AreEqual(0, PhoneTrack.Parse(document).WindowMs);
            document["windowMs"] = "4000";
            Assert.AreEqual(0, PhoneTrack.Parse(document).WindowMs);
        }

        [Test]
        public void APositionCarriesItsTrack()
        {
            var track = PhoneTrack.Parse(Document(Fit(SentAt, 1, 1, 1)));
            var phone = new ToolPosition("id", "workshop", 1f, 2f, 0.5f, 4, null, track);
            Assert.AreSame(track, phone.Track);
            Assert.IsNull(new ToolPosition("id", "workshop", 1f, 2f, 0.5f, 4, null).Track);
        }
    }
}
