using System;

namespace GP.Core.Ar
{
    /// <summary>
    /// Which way the phone's back points along the floor, from the camera's forward and up
    /// directions. The walk alignment needs it for the body's pull on the receivers' fits: the
    /// user stands behind the phone.
    /// </summary>
    public static class FloorFacing
    {
        /// <summary>
        /// Held upright, that is where the camera looks. Tipped towards the floor (held like a map)
        /// the camera looks down and says little, and the top of the screen takes over; tipped
        /// towards the ceiling, the bottom of it. Blended, so there is no angle at which it flips.
        /// <paramref name="upX"/> and <paramref name="upZ"/> are the camera's up as the screen is
        /// turned, so portrait and landscape both work. A unit vector, or (0, 0) when there is
        /// nothing to go by.
        /// </summary>
        public static FloorPoint Of(double forwardX, double forwardY, double forwardZ, double upX, double upZ)
        {
            var x = forwardX - forwardY * upX;
            var z = forwardZ - forwardY * upZ;
            var length = Math.Sqrt(x * x + z * z);
            return length > 1e-6 ? new FloorPoint(x / length, z / length) : new FloorPoint(0, 0);
        }

        /// <summary>
        /// How many degrees a spot (<paramref name="dx"/>, <paramref name="dz"/>) away along the
        /// floor is to the right (positive) or left of <paramref name="facing"/>, -180 to 180.
        /// Null when the phone faces straight up or down and there is no "ahead" to measure from.
        /// </summary>
        public static double? BearingDegrees(FloorPoint facing, double dx, double dz)
        {
            if (facing.X == 0 && facing.Z == 0) return null;
            return Math.Atan2(facing.Z * dx - facing.X * dz, facing.X * dx + facing.Z * dz) * 180.0 / Math.PI;
        }
    }
}
