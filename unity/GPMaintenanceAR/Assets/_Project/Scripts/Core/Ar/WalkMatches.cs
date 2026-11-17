using System;
using System.Collections.Generic;
using GP.Core.Domain;

namespace GP.Core.Ar
{
    /// <summary>
    /// The aligner's working table: each fit of the receivers beside where the camera was, and which
    /// way the phone faced, over the seconds the fit was made from. Turns that into the pairs the
    /// rigid fit takes, and afterwards into how far the answer can be trusted.
    /// </summary>
    internal sealed class WalkMatches
    {
        private readonly List<Matched> _matched = new List<Matched>();
        private readonly List<PointPair> _pairs = new List<PointPair>();
        // Beside each pair: which way the phone faced there, on average (shorter than one if it turned).
        private readonly List<FloorPoint> _facings = new List<FloorPoint>();

        public IReadOnlyList<PointPair> Pairs => _pairs;

        // Each fit with where the camera was, and which way the phone faced, over the fit's window.
        public void Match(List<TrackFit> fits, PoseHistory poses, ClockOffset clock, double windowSeconds, double lagSeconds)
        {
            _matched.Clear();
            foreach (var fit in fits)
            {
                var end = clock.ToPhoneSeconds(fit.LaptopMs) - lagSeconds;
                if (poses.TryMean(end - windowSeconds, end, out var spot, out var facing)) _matched.Add(new Matched(fit, spot, facing));
            }
        }

        /// <summary>
        /// The turn and shift that lay the fits over the camera's path, with the pull that fits best
        /// (or none, when it isn't to be fitted). Null with too few spots.
        /// </summary>
        public RigidFitResult Solve(bool fitsPull, out int counted, out double pull)
        {
            pull = 0;
            counted = BuildPairs(pull);
            var fit = _pairs.Count >= WalkAligner.MinPairs ? RigidFit2D.Solve(_pairs) : null;
            if (fit == null || !fitsPull) return fit;

            // The spots and their weights are the same for every pull, so the misfits compare fairly.
            var best = fit.RmsResidual * fit.RmsResidual;
            for (var candidate = WalkAligner.MinPullMetres; candidate <= WalkAligner.MaxPullMetres + 1e-9; candidate += WalkAligner.PullStepMetres)
            {
                BuildPairs(candidate);
                var tried = RigidFit2D.Solve(_pairs);
                if (tried == null) continue;
                var score = tried.RmsResidual * tried.RmsResidual + WalkAligner.PullHold * candidate * candidate;
                if (score >= best) continue;
                best = score;
                pull = candidate;
            }
            counted = BuildPairs(pull);
            return RigidFit2D.Solve(_pairs);
        }

        // One pair per spot: fits whose camera spots lie together are averaged into one, counting as
        // a few at most. Returns how many fits the pairs count as in all.
        private int BuildPairs(double pull)
        {
            _pairs.Clear();
            _facings.Clear();
            var counted = 0;
            var count = 0;
            double weight = 0, sx = 0, sz = 0, rx = 0, rz = 0, fx = 0, fz = 0;
            var anchor = default(FloorPoint);
            foreach (var m in _matched)
            {
                if (count > 0 && m.Spot.DistanceTo(anchor) >= WalkAligner.SameSpotMetres)
                {
                    counted += Flush(count, weight, sx, sz, rx, rz, fx, fz);
                    count = 0;
                    weight = sx = sz = rx = rz = fx = fz = 0;
                }
                if (count == 0) anchor = m.Spot;
                // A fit the boards were unsure of still says something; it just counts for less.
                var w = 0.2 + 0.8 * m.Fit.Confidence;
                count++;
                weight += w;
                // The fit is where the phone was, pulled the way it faced.
                sx += w * (m.Spot.X + pull * m.Facing.X);
                sz += w * (m.Spot.Z + pull * m.Facing.Z);
                rx += w * m.Fit.X;
                rz += w * m.Fit.Z;
                fx += w * m.Facing.X;
                fz += w * m.Facing.Z;
            }
            if (count > 0) counted += Flush(count, weight, sx, sz, rx, rz, fx, fz);
            return counted;
        }

        private int Flush(int count, double weight, double sx, double sz, double rx, double rz, double fx, double fz)
        {
            var countsAs = Math.Min(count, WalkAligner.SameSpotCountsAs);
            _pairs.Add(new PointPair(new FloorPoint(sx / weight, sz / weight), new FloorPoint(rx / weight, rz / weight), weight / count * countsAs));
            _facings.Add(new FloorPoint(fx / weight, fz / weight));
            return countsAs;
        }

        public AlignmentEstimate Estimate(RigidFitResult fit, int counted, double pull)
        {
            var independent = 1 + (counted - 1) / WalkAligner.FitsPerIndependentOne;
            var noise = Math.Max(WalkAligner.FitNoiseMetres, fit.RmsResidual);
            var scatter = noise / Math.Sqrt(independent);
            // The turn is read off the sideways scatter (one of the two directions, hence the root
            // of two) against how far the spots spread.
            var yawScatter = scatter / Math.Sqrt(2) / Math.Max(fit.Spread, 1e-3);

            double total = 0, sx = 0, sz = 0, cx = 0, cz = 0, fx = 0, fz = 0;
            for (var i = 0; i < _pairs.Count; i++)
            {
                var w = _pairs[i].Weight;
                total += w;
                sx += w * _pairs[i].Session.X;
                sz += w * _pairs[i].Session.Z;
                cx += w * _pairs[i].Room.X;
                cz += w * _pairs[i].Room.Z;
                fx += w * _facings[i].X;
                fz += w * _facings[i].Z;
            }
            sx /= total;
            sz /= total;
            fx /= total;
            fz /= total;

            // A pull that is wrong by a metre moves each spot a metre the way the phone faced there.
            // Part of that reads as a shift of the whole walk (all of it walking one way, none
            // there and back) and part as a turn (the facings circling the walk's middle). Worked
            // out over the same spots and weights the fit used, so it is what the fit would do.
            double turn = 0, arm = 0;
            for (var i = 0; i < _pairs.Count; i++)
            {
                var w = _pairs[i].Weight;
                var ax = _pairs[i].Session.X - sx;
                var az = _pairs[i].Session.Z - sz;
                turn += w * (ax * (_facings[i].Z - fz) - az * (_facings[i].X - fx));
                arm += w * (ax * ax + az * az);
            }
            var asShift = Math.Sqrt(fx * fx + fz * fz);
            var asTurn = arm > 1e-6 ? Math.Abs(turn) / arm : 0;
            var shiftSigma = Math.Sqrt(scatter * scatter + WalkAligner.UnknownPullMetres * asShift * WalkAligner.UnknownPullMetres * asShift);
            var yawSigma = Math.Sqrt(yawScatter * yawScatter + WalkAligner.UnknownPullMetres * asTurn * WalkAligner.UnknownPullMetres * asTurn);
            return new AlignmentEstimate(fit.Alignment, fit.Count, fit.Spread, fit.RmsResidual, yawSigma, shiftSigma, new FloorPoint(cx / total, cz / total), pull, asTurn);
        }

        private readonly struct Matched
        {
            public Matched(TrackFit fit, FloorPoint spot, FloorPoint facing)
            {
                Fit = fit;
                Spot = spot;
                Facing = facing;
            }

            public TrackFit Fit { get; }
            public FloorPoint Spot { get; }
            public FloorPoint Facing { get; }
        }
    }
}
