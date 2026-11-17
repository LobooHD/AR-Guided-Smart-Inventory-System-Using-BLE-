using System;
using System.Collections.Generic;

namespace GP.Core.Ar
{
    /// <summary>One spot known in both frames: where the camera was, and where the receivers put the phone.</summary>
    public readonly struct PointPair
    {
        public PointPair(FloorPoint session, FloorPoint room, double weight)
        {
            Session = session;
            Room = room;
            Weight = weight;
        }

        public FloorPoint Session { get; }
        public FloorPoint Room { get; }

        /// <summary>How much this pair counts, from the fit's confidence. Not positive: ignored.</summary>
        public double Weight { get; }
    }

    /// <summary>What <see cref="RigidFit2D"/> found, and how far to trust it.</summary>
    public sealed class RigidFitResult
    {
        public RigidFitResult(RoomAlignment alignment, int count, double rmsResidual, double spread)
        {
            Alignment = alignment;
            Count = count;
            RmsResidual = rmsResidual;
            Spread = spread;
        }

        public RoomAlignment Alignment { get; }

        /// <summary>Pairs that counted.</summary>
        public int Count { get; }

        /// <summary>How far the pairs sit from the answer, metres (root mean square, by weight).</summary>
        public double RmsResidual { get; }

        /// <summary>
        /// How far the camera's spots spread around their middle, metres (root mean square, by
        /// weight). The turn is only as good as this is long: a metre of noise over a metre of walk
        /// is a guess, over five metres it is a few degrees.
        /// </summary>
        public double Spread { get; }
    }

    /// <summary>
    /// Finds the turn and shift that lay the camera's track on the receivers' track: weighted least
    /// squares, solved exactly (no search), then solved again a few times with the pairs that sit
    /// far from the answer counting less, because a receiver fit is sometimes metres off. No scale:
    /// both tracks are in metres. Pure, so it is unit tested.
    /// </summary>
    public static class RigidFit2D
    {
        /// <summary>A pair this close to the answer counts in full; beyond it, less in proportion (metres).</summary>
        public const double FullWeightWithinMetres = 0.8;

        private const int Reweightings = 3;

        /// <summary>The camera's spots must spread at least this much for a turn to exist at all (metres).</summary>
        private const double MinSpreadMetres = 1e-3;

        /// <summary>
        /// Null when there is nothing to solve: fewer than two usable pairs, or the camera never moved.
        /// </summary>
        public static RigidFitResult Solve(IReadOnlyList<PointPair> pairs)
        {
            if (pairs == null) return null;
            var usable = new List<PointPair>(pairs.Count);
            foreach (var p in pairs)
            {
                if (p.Weight > 0 && IsFinite(p.Weight) && IsFinite(p.Session) && IsFinite(p.Room)) usable.Add(p);
            }
            if (usable.Count < 2) return null;

            var weights = new double[usable.Count];
            for (var i = 0; i < weights.Length; i++) weights[i] = usable[i].Weight;

            if (!TrySolve(usable, weights, out var alignment)) return null;
            for (var round = 0; round < Reweightings; round++)
            {
                for (var i = 0; i < weights.Length; i++)
                {
                    var residual = alignment.ToRoom(usable[i].Session).DistanceTo(usable[i].Room);
                    weights[i] = usable[i].Weight * FullWeightWithinMetres / Math.Max(residual, FullWeightWithinMetres);
                }
                if (!TrySolve(usable, weights, out alignment)) return null;
            }

            // Reported by each pair's own weight, not the reduced one, so one wild pair still shows.
            double total = 0, squared = 0, meanX = 0, meanZ = 0;
            foreach (var p in usable)
            {
                total += p.Weight;
                meanX += p.Weight * p.Session.X;
                meanZ += p.Weight * p.Session.Z;
                var residual = alignment.ToRoom(p.Session).DistanceTo(p.Room);
                squared += p.Weight * residual * residual;
            }
            meanX /= total;
            meanZ /= total;
            double spreadSquared = 0;
            foreach (var p in usable)
            {
                var dx = p.Session.X - meanX;
                var dz = p.Session.Z - meanZ;
                spreadSquared += p.Weight * (dx * dx + dz * dz);
            }
            return new RigidFitResult(alignment, usable.Count, Math.Sqrt(squared / total), Math.Sqrt(spreadSquared / total));
        }

        // The exact answer for fixed weights: subtract each track's weighted middle, the turn is the
        // angle that best lines the leftovers up, and the shift carries one middle onto the other.
        private static bool TrySolve(List<PointPair> pairs, double[] weights, out RoomAlignment alignment)
        {
            alignment = default;
            double total = 0, sx = 0, sz = 0, rx = 0, rz = 0;
            for (var i = 0; i < pairs.Count; i++)
            {
                var w = weights[i];
                total += w;
                sx += w * pairs[i].Session.X;
                sz += w * pairs[i].Session.Z;
                rx += w * pairs[i].Room.X;
                rz += w * pairs[i].Room.Z;
            }
            if (!(total > 0)) return false;
            sx /= total;
            sz /= total;
            rx /= total;
            rz /= total;

            double cross = 0, dot = 0, spread = 0;
            for (var i = 0; i < pairs.Count; i++)
            {
                var w = weights[i];
                var ax = pairs[i].Session.X - sx;
                var az = pairs[i].Session.Z - sz;
                var px = pairs[i].Room.X - rx;
                var pz = pairs[i].Room.Z - rz;
                cross += w * (ax * pz - az * px);
                dot += w * (ax * px + az * pz);
                spread += w * (ax * ax + az * az);
            }
            if (Math.Sqrt(spread / total) < MinSpreadMetres) return false;
            // Both zero: the room's spots don't move though the camera's do, so no turn is better than another.
            if (Math.Abs(cross) < 1e-12 && Math.Abs(dot) < 1e-12) return false;

            var yaw = Math.Atan2(cross, dot);
            var c = Math.Cos(yaw);
            var s = Math.Sin(yaw);
            alignment = new RoomAlignment(yaw, rx - (sx * c - sz * s), rz - (sx * s + sz * c));
            return true;
        }

        private static bool IsFinite(double v) => !double.IsNaN(v) && !double.IsInfinity(v);

        private static bool IsFinite(FloorPoint p) => IsFinite(p.X) && IsFinite(p.Z);
    }
}
