using System;

namespace GP.Core.Ar
{
    /// <summary>
    /// A spot on the floor in metres, seen from above: either in the room's frame (x from the left
    /// wall, z from the door wall, as <see cref="GP.Core.Domain.ToolPosition"/>) or in the AR
    /// session's frame (Unity's x and z; height is left out because both frames agree on "up").
    /// Doubles, because the alignment sums many small differences.
    /// </summary>
    public readonly struct FloorPoint
    {
        public FloorPoint(double x, double z)
        {
            X = x;
            Z = z;
        }

        public double X { get; }
        public double Z { get; }

        /// <summary>False when either part is not a number or is infinite.</summary>
        public bool IsNumber => !double.IsNaN(X) && !double.IsInfinity(X) && !double.IsNaN(Z) && !double.IsInfinity(Z);

        public double DistanceTo(FloorPoint other)
        {
            var dx = X - other.X;
            var dz = Z - other.Z;
            return Math.Sqrt(dx * dx + dz * dz);
        }

        public override string ToString() => $"({X:0.00}, {Z:0.00})";
    }
}
