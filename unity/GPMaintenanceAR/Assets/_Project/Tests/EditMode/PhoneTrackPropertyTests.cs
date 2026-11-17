using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Ar;
using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>Random and hostile documents into the phone track's parser: it must never throw and never keep nonsense.</summary>
    public class PhoneTrackPropertyTests
    {
        // ---------- PhoneTrack fuzz ----------

        private static object RandomValue(Rng rng, int depth)
        {
            switch ((int)(rng.NextDouble() * 22))
            {
                case 0: return null;
                case 1: return "text";
                case 2: return true;
                case 3: return (int)rng.Range(-1e9, 1e9);
                case 4: return (long)rng.Range(-9e18, 9e18);
                case 5: return rng.Range(-1e6, 1e6);
                case 6: return double.NaN;
                case 7: return double.PositiveInfinity;
                case 8: return double.NegativeInfinity;
                case 9: return double.MaxValue;
                case 10: return -double.MaxValue;
                case 11: return 0L;
                case 12: return (float)rng.Range(-100, 100);
                case 13: return 1e-300;
                case 14: return new long[] { 1, 2 };
                case 15: return new object[] { null, null };
                case 16: return new DateTime(2026, 1, 1);
                case 17: return (decimal)1.5;
                case 18: return depth > 3 ? null : new List<object> { RandomValue(rng, depth + 1), RandomValue(rng, depth + 1) };
                case 19: return depth > 3 ? null : new Dictionary<string, object> { ["t"] = RandomValue(rng, depth + 1), ["x"] = RandomValue(rng, depth + 1), ["b"] = RandomValue(rng, depth + 1) };
                case 20: return long.MinValue;
                default: return ulong.MaxValue;
            }
        }

        private static Dictionary<string, object> RandomFit(Rng rng, long sentAt)
        {
            var d = new Dictionary<string, object>();
            foreach (var key in new[] { "t", "x", "z", "c", "b" })
            {
                var r = rng.NextDouble();
                if (r < 0.15) continue;
                if (r < 0.6 && key != "b") d[key] = key == "t" ? (object)(sentAt - (long)rng.Range(-2000, 70_000)) : rng.Range(-20, 20);
                else d[key] = RandomValue(rng, 0);
            }
            if (rng.NextDouble() < 0.3)
            {
                var b = new Dictionary<string, object>();
                var boards = (int)(rng.NextDouble() * 30);
                for (var i = 0; i < boards; i++) b["r" + i] = rng.NextDouble() < 0.7 ? (object)new List<object> { rng.Range(-100, -30), (long)rng.Range(0, 9000) } : RandomValue(rng, 1);
                d["b"] = b;
            }
            return d;
        }

        [Test]
        public void PhoneTrackParseNeverThrowsAndNeverReturnsGarbage()
        {
            var rng = new Rng(3);
            const long sentAt = 1_760_000_000_000;
            var parsed = 0;
            for (var trial = 0; trial < 3000; trial++)
            {
                var doc = new Dictionary<string, object>();
                foreach (var key in new[] { "track", "sentAt", "sentSteady", "run", "windowMs" })
                {
                    var r = rng.NextDouble();
                    if (r < 0.1) continue;
                    if (key == "track" && r < 0.8)
                    {
                        var list = new List<object>();
                        var n = (int)(rng.NextDouble() * (trial % 50 == 0 ? 10_000 : 20));
                        for (var i = 0; i < n; i++) list.Add(rng.NextDouble() < 0.9 ? RandomFit(rng, sentAt) : RandomValue(rng, 0));
                        doc[key] = list;
                    }
                    else if (key == "sentAt" && r < 0.8) doc[key] = r < 0.4 ? (object)sentAt : (double)sentAt;
                    else if (key == "sentSteady" && r < 0.5) doc[key] = (long)rng.Range(0, 1e9);
                    else doc[key] = RandomValue(rng, 0);
                }
                PhoneTrack track = null;
                Assert.DoesNotThrow(() => track = PhoneTrack.Parse(doc), $"trial {trial}");
                if (track == null) continue;
                parsed++;
                Assert.LessOrEqual(track.Fits.Count, PhoneTrack.MaxFits);
                Assert.IsNotNull(track.Run);
                double last = double.NegativeInfinity;
                foreach (var f in track.Fits)
                {
                    Assert.IsFalse(double.IsNaN(f.LaptopMs) || double.IsInfinity(f.LaptopMs) || double.IsNaN(f.X) || double.IsInfinity(f.X) || double.IsNaN(f.Z) || double.IsInfinity(f.Z), $"trial {trial}");
                    Assert.GreaterOrEqual(f.LaptopMs, last, "oldest first");
                    last = f.LaptopMs;
                    if (f.Boards != null) Assert.LessOrEqual(f.Boards.Count, 16);
                }
            }
            Assert.Greater(parsed, 500);
        }

        [Test]
        public void PhoneTrackKeepsTheNewestFitsOfAHugeDocumentAndOrdersTies()
        {
            const long sentAt = 1_760_000_000_000;
            var fits = new List<object>();
            for (var i = 0; i < 10_000; i++)
                fits.Add(new Dictionary<string, object> { ["t"] = sentAt - (i % 50) * 1000L, ["x"] = (double)(i % 50), ["z"] = 1, ["c"] = 1L });
            var doc = new Dictionary<string, object> { ["track"] = fits, ["sentAt"] = sentAt };
            var track = PhoneTrack.Parse(doc);
            Assert.AreEqual(PhoneTrack.MaxFits, track.Fits.Count);
            for (var i = 1; i < track.Fits.Count; i++) Assert.GreaterOrEqual(track.Fits[i].LaptopMs, track.Fits[i - 1].LaptopMs);
            Assert.AreEqual((double)sentAt, track.Fits[track.Fits.Count - 1].LaptopMs);
        }

        [Test]
        public void PhoneTrackFitsAreOnTheSteadyClockWhenGivenAndAgeSurvivesAWallClockStep()
        {
            const long sentAt = 1_760_000_000_000;
            var doc = new Dictionary<string, object>
            {
                ["track"] = new List<object> { new Dictionary<string, object> { ["t"] = sentAt - 3000, ["x"] = 1.0, ["z"] = 2.0, ["c"] = 1.0 } },
                ["sentAt"] = sentAt, ["sentSteady"] = 777_000L, ["run"] = "q", ["windowMs"] = 4000L,
            };
            var track = PhoneTrack.Parse(doc);
            Assert.AreEqual(774_000.0, track.Fits[0].LaptopMs);
            Assert.AreEqual(777_000.0, track.SentMs);
            Assert.AreEqual(4000, track.WindowMs);
        }
    }
}
