using System;

namespace GP.Core.Navigation
{
    /// <summary>
    /// Turns "where am I facing" and "where is the tool" into one arrow.
    ///
    /// Works on the ground plane only (x and z), because nobody needs an arrow telling them
    /// to look at the ceiling. Uses Unity's axes: x right, z forward, y up.
    /// </summary>
    public sealed class DirectionResolver
    {
        // When the phone points almost straight down (or up), its forward direction has almost no
        // ground-plane part, and the angle to the tool flips wildly. Below this we give no arrow.
        private const float MinForwardOnGround = 0.15f;

        private readonly GuidanceSettings _settings;

        public DirectionResolver(GuidanceSettings settings)
        {
            _settings = settings ?? throw new ArgumentNullException(nameof(settings));
            if (!(settings.ReachedDistance > 0 && settings.ReachedDistance <= settings.CloseDistance))
                throw new ArgumentException("ReachedDistance must be above 0 and no more than CloseDistance.", nameof(settings));
            if (!(settings.ForwardHalfAngle > 0 && settings.ForwardHalfAngle < settings.BackwardHalfAngle && settings.BackwardHalfAngle <= 180))
                throw new ArgumentException("Need 0 < ForwardHalfAngle < BackwardHalfAngle <= 180.", nameof(settings));
        }

        /// <param name="forwardX">Camera forward, x part.</param>
        /// <param name="forwardZ">Camera forward, z part.</param>
        /// <param name="toTargetX">Target minus camera position, x part.</param>
        /// <param name="toTargetZ">Target minus camera position, z part.</param>
        /// <returns><see cref="GuidanceCue.None"/> when there is no trustworthy answer this frame.</returns>
        public GuidanceCue Resolve(float forwardX, float forwardZ, float toTargetX, float toTargetZ)
        {
            if (!IsFinite(forwardX) || !IsFinite(forwardZ) || !IsFinite(toTargetX) || !IsFinite(toTargetZ))
                return GuidanceCue.None;

            var distance = MathF.Sqrt(toTargetX * toTargetX + toTargetZ * toTargetZ);

            if (distance <= _settings.ReachedDistance) return GuidanceCue.Reached;
            if (distance <= _settings.CloseDistance) return GuidanceCue.ToolClose;

            return ResolveDirection(forwardX, forwardZ, toTargetX, toTargetZ);
        }

        /// <summary>
        /// Only which way to turn (forward, left, right, back), whatever the distance. Used when the
        /// target is an estimate from beacon readings: its distance is too rough to say "reached".
        /// </summary>
        public GuidanceCue ResolveDirection(float forwardX, float forwardZ, float toTargetX, float toTargetZ)
        {
            if (!IsFinite(forwardX) || !IsFinite(forwardZ) || !IsFinite(toTargetX) || !IsFinite(toTargetZ))
                return GuidanceCue.None;
            if (MathF.Sqrt(forwardX * forwardX + forwardZ * forwardZ) < MinForwardOnGround) return GuidanceCue.None;

            var angle = SignedAngleDegrees(forwardX, forwardZ, toTargetX, toTargetZ);
            var absAngle = MathF.Abs(angle);

            if (absAngle <= _settings.ForwardHalfAngle) return GuidanceCue.Forward;
            if (absAngle >= _settings.BackwardHalfAngle) return GuidanceCue.Backward;
            return angle > 0 ? GuidanceCue.Right : GuidanceCue.Left;
        }

        /// <summary>Angle from forward to target, positive when the target is to the right.</summary>
        public static float SignedAngleDegrees(float fx, float fz, float tx, float tz)
        {
            // Cross product's y part tells left from right; dot product tells front from back.
            var cross = fz * tx - fx * tz;
            var dot = fx * tx + fz * tz;
            return MathF.Atan2(cross, dot) * (180f / MathF.PI);
        }

        private static bool IsFinite(float value) => !float.IsNaN(value) && !float.IsInfinity(value);
    }
}
