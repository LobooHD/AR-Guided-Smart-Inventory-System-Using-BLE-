using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Ar;
using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    /// <summary>End-to-end walks through the rig: how often, how soon and how right the pin is.</summary>
    public class ArFinderWalkStatsTests
    {
        private static readonly (string Name, Func<WalkSimulation, WalkSimulation> Make, int Seconds)[] Routes =
        {
            ("out-and-back", s => s.From(0.8, 0.8).WalkTo(0.8, 5.6).WalkTo(0.8, 0.8), 40),
            ("L", s => s.LShapedWalk(), 40),
            ("loop", s => s.From(0.8, 0.8).WalkTo(0.8, 5.6).WalkTo(3.1, 5.6).WalkTo(3.1, 0.8).WalkTo(0.8, 0.8), 45),
            ("pace-3m", s => s.From(1.5, 1.5).WalkTo(1.5, 4.5).WalkTo(1.5, 1.5).WalkTo(1.5, 4.5).WalkTo(1.5, 1.5), 45),
            ("stand", s => s.From(2.0, 3.0), 45),
            ("walk-then-stand-60", s => s.From(0.8, 0.8).WalkTo(0.8, 5.6).WalkTo(3.1, 5.6).Stand(70), 100),
        };

        private sealed class Result
        {
            public string Route, Config;
            public ulong Seed;
            public int Drops;
            public double WorstRatio, WorstMetres;
            public bool HasPinAtEnd;
        }

        private static Result Run(int route, ulong seed, double noise, double shadowDb, string config)
        {
            var sim = Routes[route].Make(new WalkSimulation(seed) { FastNoiseDb = 4 * noise, SlowNoiseDb = 5 * noise, FacingBiasDb = shadowDb });
            var rig = new ArFinderRig();
            var rng = new Rng(seed + 1000);
            // The receivers' own place for the tool: sure (0.8), and off by what a sure fix is off by (about 0.4 m a side).
            rig.PlaceTool(ArFinderRig.ToolSpot.X + 0.4 * rng.Gaussian(), ArFinderRig.ToolSpot.Z + 0.4 * rng.Gaussian());
            var driver = new ArFinderDriver(rig, sim);
            var result = new Result { Route = Routes[route].Name, Seed = seed, Config = config };
            var hadPin = false;
            driver.Run(Routes[route].Seconds, _ =>
            {
                var s = rig.State;
                if (s.HasPin)
                {
                    result.WorstRatio = Math.Max(result.WorstRatio, driver.PinError / s.PinRadiusMetres);
                    result.WorstMetres = Math.Max(result.WorstMetres, driver.PinError);
                }
                else if (hadPin) result.Drops++;
                hadPin = s.HasPin;
            });
            result.HasPinAtEnd = rig.State.HasPin;
            return result;
        }

        [Test]
        public void StandingNeverPinsAndNoPinIsEverFarOutsideItsCircle()
        {
            var all = new List<Result>();
            var configs = new[] { ("noise x1", 1.0, 0.0), ("noise x0.5", 0.5, 0.0), ("noise x2", 2.0, 0.0), ("shadow 6 dB", 1.0, 6.0) };
            for (var r = 0; r < Routes.Length; r++)
                foreach (var (name, noise, shadow) in configs)
                    for (ulong seed = 0; seed < 12; seed++)
                        all.Add(Run(r, seed, noise, shadow, name));

            // Standing still must never give a pin.
            Assert.IsFalse(all.Where(x => x.Route == "stand").Any(x => x.HasPinAtEnd), "a pin from standing still");
            // The circle is drawn to hold the tool. At its worst moment, with twice the noise, a
            // simulated pin was 2.4 circles off; with the noise as measured, 1.3.
            var bad = all.Where(x => x.WorstRatio > 2.5).ToList();
            Assert.AreEqual(0, bad.Count, "runs with a pin more than 2.5 radii from the truth at some moment: " +
                string.Join("; ", bad.Select(x => $"{x.Route}/{x.Config}/{x.Seed} {x.WorstRatio:0.0}")));
            // In metres too, now that the circle is never small: at its worst moment a pin was
            // 2.7 m off with the noise as measured (2.3 m with the body's shadow, 1.3 m at half
            // the noise) and 4.9 m at twice the noise.
            var far = all.Where(x => x.WorstMetres > (x.Config == "noise x2" ? 5.5 : 3.0)).ToList();
            Assert.AreEqual(0, far.Count, "runs with a pin too many metres from the truth at some moment: " +
                string.Join("; ", far.Select(x => $"{x.Route}/{x.Config}/{x.Seed} {x.WorstMetres:0.0} m")));
        }

        [Test]
        public void APinThatIsUpStaysUpWhileTheCameraKeepsItsPath()
        {
            var drops = 0;
            for (var r = 0; r < Routes.Length; r++)
                for (ulong seed = 0; seed < 12; seed++)
                    drops += Run(r, seed, 1.0, 0, "x1").Drops;
            Assert.AreEqual(0, drops, "a pin that was up came down with no break of the camera path");
        }
    }
}
