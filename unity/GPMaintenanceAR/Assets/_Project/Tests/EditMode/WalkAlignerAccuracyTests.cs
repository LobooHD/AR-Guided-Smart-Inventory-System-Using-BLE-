using System;
using System.Collections.Generic;
using GP.Core.Ar;
using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>
    /// The aligner against simulated walks (WalkSimulation). The statistical tests run fixed seeds
    /// and allow about half as much error again as measured when they were written, so a change
    /// that makes the alignment worse trips them and nothing else does.
    /// </summary>
    public class WalkAlignerAccuracyTests
    {
        private const int Walks = 60;

        private static readonly FloorPoint FarEnd = new FloorPoint(WalkSimulation.Width / 2, WalkSimulation.Depth - 1.0);

        private static double Median(List<double> values) => Percentile(values, 0.5);

        private static double Percentile(List<double> values, double fraction)
        {
            var sorted = new List<double>(values);
            sorted.Sort();
            return sorted[Math.Min(sorted.Count - 1, (int)(sorted.Count * fraction))];
        }

        // Yaw and drawn errors of the answer in use after this many seconds, over the fixed seeds.
        private static (List<double> yaw, List<double> drawn, List<double> sigma) Walk(double seconds, Action<WalkSimulation> shape = null, Action<WalkAligner> tune = null)
        {
            var yaw = new List<double>();
            var drawn = new List<double>();
            var sigma = new List<double>();
            for (ulong seed = 0; seed < Walks; seed++)
            {
                var sim = new WalkSimulation(seed).LShapedWalk();
                shape?.Invoke(sim);
                var aligner = new WalkAligner();
                tune?.Invoke(aligner);
                sim.Feed(aligner, seconds);
                Assert.NotNull(aligner.Current, $"seed {seed}: no answer after {seconds} s");
                yaw.Add(sim.YawErrorDegrees(aligner.Current));
                drawn.Add(sim.DrawnErrorMetres(aligner.Current, FarEnd));
                sigma.Add(aligner.Current.SigmaAt(FarEnd));
            }
            TestContext.WriteLine($"{seconds} s: yaw median {Median(yaw):0.0} p90 {Percentile(yaw, 0.9):0.0} deg, drawn median {Median(drawn):0.00} p90 {Percentile(drawn, 0.9):0.00} m, sigma median {Median(sigma):0.00} m");
            return (yaw, drawn, sigma);
        }

        [Test]
        public void AWalkWithoutNoiseFindsTheRoom()
        {
            for (ulong seed = 0; seed < 10; seed++)
            {
                var sim = new WalkSimulation(seed) { FastNoiseDb = 0, SlowNoiseDb = 0, ExtraTripSeconds = 0 }.LShapedWalk();
                var aligner = new WalkAligner();
                sim.Feed(aligner, 14);
                Assert.NotNull(aligner.Current);
                Assert.Less(sim.YawErrorDegrees(aligner.Current), 9.0, $"seed {seed}");
                Assert.Less(sim.DrawnErrorMetres(aligner.Current, FarEnd), 0.45, $"seed {seed}");
                Assert.AreEqual(WalkNeed.Nothing, aligner.Need);
            }
        }

        [Test]
        public void TwelveSecondsOfNoisyWalkingGiveARoughPin()
        {
            var (yaw, drawn, _) = Walk(12);
            Assert.Less(Median(yaw), 18.0);
            Assert.Less(Percentile(yaw, 0.9), 40.0);
            Assert.Less(Median(drawn), 1.4);
            Assert.Less(Percentile(drawn, 0.9), 2.3);
        }

        [Test]
        public void WalkingOnMakesItBetter()
        {
            Action<WalkSimulation> aroundTheRoom = sim => sim.LShapedWalk().WalkTo(3.2, 1.0).WalkTo(1.0, 1.0).WalkTo(1.0, 5.6);
            var (_, early, earlySigma) = Walk(12, aroundTheRoom);
            var (yaw, late, lateSigma) = Walk(30, aroundTheRoom);
            Assert.Less(Median(late), Median(early));
            Assert.Less(Median(lateSigma), Median(earlySigma));
            Assert.Less(Median(yaw), 12.0);
            Assert.Less(Median(late), 0.9);
            Assert.Less(Percentile(late, 0.9), 1.6);
        }

        [Test]
        public void MatchingAFitWithTheWindowItCameFromBeatsMatchingItWithItsMoment()
        {
            var (_, modelled, _) = Walk(14);
            // Lag of minus half a window: each fit against where the camera was around the fit's own time.
            var (_, ignored, _) = Walk(14, null, aligner => aligner.LagSeconds = -2.0);
            Assert.Less(Median(modelled), 0.75 * Median(ignored));
        }

        [Test]
        public void TheStatedUncertaintyIsHonestInTheSimulation()
        {
            foreach (var seconds in new[] { 12.0, 30.0 })
            {
                var (_, drawn, sigma) = Walk(seconds);
                var within = 0;
                for (var i = 0; i < drawn.Count; i++)
                {
                    if (drawn[i] <= 2 * sigma[i]) within++;
                }
                // An error in two directions falls within two sigmas about 86 times in 100 if the sigma is right.
                Assert.GreaterOrEqual(within, (int)(Walks * 0.85), $"{seconds} s");
                // And not by claiming to know nothing.
                Assert.Less(Median(sigma), 2.0, $"{seconds} s");
            }
        }

        [Test]
        public void ThePullOfThePhonesFacingIsFittedNotMistakenForATurn()
        {
            // Boards ahead of the phone hear it 8 dB louder, boards behind 8 dB quieter.
            Action<WalkSimulation> shape = sim =>
            {
                sim.LShapedWalk().WalkTo(3.2, 1.0).WalkTo(1.0, 1.0).WalkTo(1.0, 5.6);
                sim.FacingBiasDb = 8;
            };
            var (fitted, fittedDrawn, _) = Walk(30, shape);
            var (ignored, _, _) = Walk(30, shape, aligner => aligner.FitsPull = false);
            Assert.Less(Median(fitted), 12.0);
            Assert.Less(Median(fittedDrawn), 0.9);
            Assert.Greater(Median(ignored), 1.5 * Median(fitted));
        }

        /// <summary>
        /// Prints the table in docs/research/2026-11-17-ar-walk-alignment.md ("the aligner as
        /// built"). Not a check: run it by name after changing the aligner and copy the rows.
        /// </summary>
        [Test, Explicit]
        public void TheTableInTheResearchNote()
        {
            foreach (var aheadLouderDb in new[] { 0.0, 6.0, 10.0 })
            {
                foreach (var around in new[] { false, true })
                {
                    foreach (var fitsPull in around ? new[] { true, false } : new[] { true })
                    {
                        var (yaw, drawn, _) = Walk(around ? 30 : 12, sim =>
                        {
                            if (around) sim.WalkTo(3.2, 1.0).WalkTo(1.0, 1.0).WalkTo(1.0, 5.6);
                            sim.FacingBiasDb = aheadLouderDb;
                        }, aligner => aligner.FitsPull = fitsPull);
                        TestContext.WriteLine($"| {(around ? "Around the room, 30 s" : "L, 12 s")}{(fitsPull ? "" : ", pull not fitted")} | {aheadLouderDb:0} dB | " +
                            $"{Median(yaw):0.0}° ({Percentile(yaw, 0.9):0.0}°) | {Median(drawn):0.00} m ({Percentile(drawn, 0.9):0.00}) |");
                    }
                }
            }
        }

        [Test]
        public void TheUncertaintyStaysHonestInTheSimulationWhenThePhonesFacingPullsTheFits()
        {
            var far = new FloorPoint(3.5, 0.5);
            foreach (var seconds in new[] { 12.0, 30.0 })
            {
                var within = 0;
                for (ulong seed = 0; seed < Walks; seed++)
                {
                    var sim = new WalkSimulation(seed) { FacingBiasDb = 8 }.LShapedWalk();
                    var aligner = new WalkAligner();
                    sim.Feed(aligner, seconds);
                    Assert.NotNull(aligner.Current);
                    if (sim.DrawnErrorMetres(aligner.Current, far) <= 2 * aligner.Current.SigmaAt(far)) within++;
                }
                Assert.GreaterOrEqual(within, (int)(Walks * 0.85), $"{seconds} s");
            }
        }
    }
}
