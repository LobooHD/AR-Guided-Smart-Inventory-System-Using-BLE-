using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Ar;
using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>Random inputs against brute force: the camera path's averages and the clock offset. Written by the tester to break them.</summary>
    public class PoseAndClockPropertyTests
    {
        // ---------- PoseHistory against numerical integration ----------

        private static double Lerp(List<(double t, double x, double z, double fx, double fz)> s, double time, out double z, out double fx, out double fz)
        {
            // constant before the first and after the last, straight between
            if (time <= s[0].t) { z = s[0].z; fx = s[0].fx; fz = s[0].fz; return s[0].x; }
            if (time >= s[s.Count - 1].t) { var l = s[s.Count - 1]; z = l.z; fx = l.fx; fz = l.fz; return l.x; }
            var i = 0;
            while (s[i + 1].t < time) i++;
            var a = s[i];
            var b = s[i + 1];
            var f = (time - a.t) / (b.t - a.t);
            z = a.z + (b.z - a.z) * f;
            fx = a.fx + (b.fx - a.fx) * f;
            fz = a.fz + (b.fz - a.fz) * f;
            return a.x + (b.x - a.x) * f;
        }

        [Test]
        public void PoseHistoryMeanMatchesNumericalIntegrationIncludingEndsAndHoles()
        {
            var rng = new Rng(7);
            var checkedTrue = 0;
            var checkedFalse = 0;
            for (var trial = 0; trial < 300; trial++)
            {
                var h = new PoseHistory(1e6);
                var s = new List<(double t, double x, double z, double fx, double fz)>();
                var t = rng.Range(-50, 50);
                var n = 2 + (int)(rng.NextDouble() * 40);
                for (var i = 0; i < n; i++)
                {
                    var gap = rng.NextDouble() < 0.1 ? rng.Range(0.7, 3) : rng.Range(0.1, 0.5);
                    t += gap;
                    var a = rng.Range(-Math.PI, Math.PI);
                    var p = (t, rng.Range(-5, 5), rng.Range(-5, 5), Math.Cos(a), Math.Sin(a));
                    s.Add(p);
                    h.Add(p.t, new FloorPoint(p.Item2, p.Item3), new FloorPoint(p.Item4, p.Item5));
                }
                Assert.AreEqual(n, h.Count);
                for (var q = 0; q < 40; q++)
                {
                    var from = rng.Range(s[0].t - 1.5, s[s.Count - 1].t + 1.0);
                    var to = from + (rng.NextDouble() < 0.1 ? 0 : rng.Range(0, 6));
                    var oldest = s[0].t;
                    var newest = s[s.Count - 1].t;
                    var expectFalse = from < oldest - 0.6 || to > newest + 0.6;
                    if (!expectFalse)
                    {
                        for (var i = 0; i + 1 < s.Count; i++)
                            if (s[i + 1].t - s[i].t > 0.6 && s[i + 1].t > from && s[i].t < to) expectFalse = true;
                    }
                    var ok = h.TryMean(from, to, out var mean, out var facing);
                    if (expectFalse)
                    {
                        // A zero-length query inside a hole may legitimately answer; only demand false when the span is positive.
                        if (to > from) { Assert.IsFalse(ok, $"trial {trial} q {q}: [{from:0.000},{to:0.000}] should be refused"); checkedFalse++; }
                        continue;
                    }
                    Assert.IsTrue(ok, $"trial {trial} q {q}: [{from:0.000},{to:0.000}] should be answered");
                    checkedTrue++;
                    double ex, ez, efx, efz;
                    if (to - from < 1e-9)
                    {
                        ex = Lerp(s, from, out ez, out efx, out efz);
                    }
                    else
                    {
                        // midpoint rule on a fine grid, plus every knot as a grid point for exactness
                        var knots = new List<double> { from, to };
                        foreach (var k in s) if (k.t > from && k.t < to) knots.Add(k.t);
                        knots.Sort();
                        ex = ez = efx = efz = 0;
                        for (var i = 0; i + 1 < knots.Count; i++)
                        {
                            const int m = 20;
                            var w = (knots[i + 1] - knots[i]) / m;
                            for (var j = 0; j < m; j++)
                            {
                                var tm = knots[i] + (j + 0.5) * w;
                                ex += Lerp(s, tm, out var z, out var fx, out var fz) * w;
                                ez += z * w; efx += fx * w; efz += fz * w;
                            }
                        }
                        var len = to - from;
                        ex /= len; ez /= len; efx /= len; efz /= len;
                    }
                    Assert.AreEqual(ex, mean.X, 1e-6, $"trial {trial} q {q} x [{from:0.000},{to:0.000}]");
                    Assert.AreEqual(ez, mean.Z, 1e-6, $"trial {trial} q {q} z");
                    // Facing is checked in AdversarialBugTests: a clipped piece of a segment reads its facing wrongly.
                }
            }
            Assert.Greater(checkedTrue, 2000);
            Assert.Greater(checkedFalse, 500);
        }

        [Test]
        public void PoseHistoryForgetsOnlyOldSamplesAndKeepsAnswering()
        {
            // keepSeconds 5 over 10 000 s at 10 Hz: memory is trimmed, answers near the newest stay right.
            var h = new PoseHistory(5);
            for (var i = 0; i < 100_000; i++) h.Add(i * 0.1, new FloorPoint(i * 0.1, 2 * i * 0.1));
            Assert.LessOrEqual(h.Count, 60);
            Assert.IsTrue(h.TryMean(9997, 9998, out var m));
            Assert.AreEqual(9997.5, m.X, 1e-6);
            Assert.AreEqual(2 * 9997.5, m.Z, 1e-6);
            Assert.IsFalse(h.TryMean(9000, 9001, out _));
        }

        // ---------- ClockOffset ----------

        [Test]
        public void ClockOffsetStaysWithinTheFastestTripAfterAnyDisturbance()
        {
            var rng = new Rng(11);
            for (var trial = 0; trial < 400; trial++)
            {
                var clock = new ClockOffset();
                var d = rng.Range(-1e5, 1e6);            // true: phone = laptop + d
                var laptop = rng.Range(0, 1e5) * 1000.0; // laptop ms in the run's own clock
                var run = "a";
                var phone = d + laptop / 1000.0;
                var sinceDisturbance = 0;
                var docs = new List<(double trip, double arrival)>();
                var docsSince = 0;
                for (var i = 0; i < 200; i++)
                {
                    var dt = rng.Range(1.5, 2.5);
                    laptop += dt * 1000;
                    var roll = rng.NextDouble();
                    var disturbed = false;
                    var quiet = docsSince >= 8 || i <= 5;
                    if (quiet && roll < 0.02) { var leap = rng.Range(2, 5000); laptop += leap * 1000; d -= leap; disturbed = true; }          // laptop clock leaps ahead
                    else if (quiet && roll < 0.04) { var leap = rng.Range(2, 5000); laptop -= leap * 1000; d += leap; disturbed = true; }      // and back
                    else if (quiet && roll < 0.06) { run = run + "x"; laptop = rng.Range(0, 1e5) * 1000.0; d = phone + dt - laptop / 1000.0; disturbed = true; } // a new run
                    if (disturbed) { sinceDisturbance = 0; docs.Clear(); docsSince = 0; }
                    var trip = Math.Min(0.3 + (-0.2 * Math.Log(1 - rng.NextDouble())), 1.2); // no trip slow enough to look like a step
                    var arrival = laptop / 1000.0 + d + trip;
                    phone = arrival;
                    clock.Add(arrival, laptop, run);
                    docs.Add((trip, arrival));
                    sinceDisturbance++;
                    docsSince++;
                    if (docsSince < 5) continue;
                    var truth = d;
                    var error = clock.ToPhoneSeconds(laptop) - (laptop / 1000.0 + truth);
                    var fastest = docs.Min(x => x.trip);
                    var bound = docs.Min(x => x.trip + ClockOffset.CreepPerSecond * (arrival - x.arrival)) + 1e-6;
                    Assert.GreaterOrEqual(error, fastest - 1e-6, $"trial {trial} doc {i}: offset better than the fastest trip is impossible");
                    Assert.LessOrEqual(error, bound, $"trial {trial} doc {i} ({docsSince} since the last disturbance): error {error:0.000} vs fastest trip {fastest:0.000}");
                }
            }
        }
    }
}
