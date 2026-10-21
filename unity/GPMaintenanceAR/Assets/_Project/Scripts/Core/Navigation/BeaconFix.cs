using System;
using System.Collections.Generic;

namespace GP.Core.Navigation
{
    /// <summary>
    /// Pins a beacon to a spot in the room from the directions of two or more turns made at
    /// different places. One turn only says "that way"; two turns from spots a metre or more apart
    /// give two lines that cross where the beacon is. Once there is a crossing the arrow can point
    /// at that spot from anywhere, with no further turns, and each later turn sharpens it. The
    /// crossing is the point nearest all the lines (least squares), and it is only trusted when it
    /// lies in front of every turn, since a turn can't see behind the user. Pure, so it is unit
    /// tested without a phone.
    /// </summary>
    public sealed class BeaconFix
    {
        private readonly struct Bearing
        {
            public Bearing(float x, float z, float headingDegrees)
            {
                X = x;
                Z = z;
                HeadingDegrees = headingDegrees;
            }

            public float X { get; }
            public float Z { get; }
            public float HeadingDegrees { get; }
        }

        private readonly List<Bearing> _bearings = new List<Bearing>();
        private readonly float _minBaselineMetres;
        private readonly float _minAngleDegrees;
        private readonly float _sameSpotMetres;
        private readonly int _maxBearings;

        /// <param name="minBaselineMetres">Two turns closer together than this are one turn, not two.</param>
        /// <param name="minAngleDegrees">Lines this nearly parallel cross too far away to mean anything.</param>
        /// <param name="sameSpotMetres">A new turn within this of an old one replaces it (the user turned again on the spot).</param>
        /// <param name="maxBearings">Only the latest turns count; old ones from across the room are stale.</param>
        public BeaconFix(float minBaselineMetres = 1f, float minAngleDegrees = 20f, float sameSpotMetres = 0.75f, int maxBearings = 4)
        {
            _minBaselineMetres = minBaselineMetres;
            _minAngleDegrees = minAngleDegrees;
            _sameSpotMetres = sameSpotMetres;
            _maxBearings = maxBearings;
        }

        public int Count => _bearings.Count;

        /// <summary>Where the beacon is (x, z in the AR session's space), or null until two turns cross.</summary>
        public (float X, float Z)? Position { get; private set; }

        public void Reset()
        {
            _bearings.Clear();
            Position = null;
        }

        /// <summary>A turn made at (x, z) that found the beacon towards <paramref name="headingDegrees"/> (0 is +Z, 90 is +X).</summary>
        public void Add(float x, float z, float headingDegrees)
        {
            if (float.IsNaN(x) || float.IsNaN(z) || float.IsNaN(headingDegrees)) return;
            _bearings.RemoveAll(b => Distance(b.X, b.Z, x, z) < _sameSpotMetres);
            _bearings.Add(new Bearing(x, z, headingDegrees));
            while (_bearings.Count > _maxBearings) _bearings.RemoveAt(0);
            Position = Solve();
        }

        /// <summary>Takes back the last turn added, when it turned out to contradict a walk that was going the right way.</summary>
        public void RemoveLast()
        {
            if (_bearings.Count == 0) return;
            _bearings.RemoveAt(_bearings.Count - 1);
            Position = Solve();
        }

        private (float X, float Z)? Solve()
        {
            if (_bearings.Count < 2) return null;
            if (!SpreadOutEnough()) return null;

            // The point nearest every line: minimise the sum of squared distances to the lines.
            // Each line contributes (I - d d^T), with d its unit direction, to a 2x2 system.
            double a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0;
            foreach (var b in _bearings)
            {
                var (dx, dz) = Direction(b.HeadingDegrees);
                double m11 = 1 - dx * dx, m12 = -dx * dz, m22 = 1 - dz * dz;
                a11 += m11; a12 += m12; a22 += m22;
                b1 += m11 * b.X + m12 * b.Z;
                b2 += m12 * b.X + m22 * b.Z;
            }
            var det = a11 * a22 - a12 * a12;
            if (Math.Abs(det) < 1e-6) return null;
            var x = (float)((a22 * b1 - a12 * b2) / det);
            var z = (float)((a11 * b2 - a12 * b1) / det);

            // A turn can't see behind the user, so a crossing behind any turn is two lines
            // diverging, not the beacon.
            foreach (var b in _bearings)
            {
                var (dx, dz) = Direction(b.HeadingDegrees);
                if ((x - b.X) * dx + (z - b.Z) * dz <= 0) return null;
            }
            return (x, z);
        }

        // At least one pair of turns far enough apart and looking in directions different enough to cross well.
        private bool SpreadOutEnough()
        {
            for (var i = 0; i < _bearings.Count; i++)
                for (var j = i + 1; j < _bearings.Count; j++)
                {
                    var a = _bearings[i];
                    var b = _bearings[j];
                    if (Distance(a.X, a.Z, b.X, b.Z) >= _minBaselineMetres
                        && AngleBetween(a.HeadingDegrees, b.HeadingDegrees) >= _minAngleDegrees)
                        return true;
                }
            return false;
        }

        private static (double, double) Direction(float headingDegrees)
        {
            var rad = headingDegrees * Math.PI / 180;
            return (Math.Sin(rad), Math.Cos(rad));
        }

        private static float Distance(float x1, float z1, float x2, float z2) =>
            (float)Math.Sqrt((x1 - x2) * (x1 - x2) + (z1 - z2) * (z1 - z2));

        private static float AngleBetween(float a, float b)
        {
            var d = Math.Abs(a - b) % 360;
            return d > 180 ? 360 - d : d;
        }
    }
}
