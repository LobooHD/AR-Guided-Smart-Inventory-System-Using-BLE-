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
        private readonly GuidanceSettings _settings;

        public DirectionResolver(GuidanceSettings settings)
        {
            _settings = settings ?? throw new ArgumentNullException(nameof(settings));
        }

        /// <param name="forwardX">Camera forward, x part.</param>
        /// <param name="forwardZ">Camera forward, z part.</param>
        /// <param name="toTargetX">Target minus camera position, x part.</param>
        /// <param name="toTargetZ">Target minus camera position, z part.</param>
        public GuidanceCue Resolve(float forwardX, float forwardZ, float toTargetX, float toTargetZ)
        {
            var distance = MathF.Sqrt(toTargetX * toTargetX + toTargetZ * toTargetZ);

            if (distance <= _settings.ReachedDistance) return GuidanceCue.Reached;
            if (distance <= _settings.CloseDistance) return GuidanceCue.ToolClose;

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
    }
}
