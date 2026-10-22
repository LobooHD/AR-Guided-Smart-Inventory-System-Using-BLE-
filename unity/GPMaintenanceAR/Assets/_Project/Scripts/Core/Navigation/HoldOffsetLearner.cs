using System;

namespace GP.Core.Navigation
{
    /// <summary>
    /// Learns how far the signal's peak sits from the beacon for the way this phone is held. The
    /// peak of a turn is not straight at the beacon: the phone sits to one side of the body, so
    /// the body shades it unevenly. How far depends on the phone and on who holds it how, which
    /// can't be told a worker. So the app learns it: whenever the user reaches a tool, the tool's
    /// spot is known, every turn made on the way can be scored, and the correction moves a little
    /// towards what those turns say. Angles are averaged on the circle, so 350 and 10 give 0.
    /// Pure, so it is unit tested without a phone.
    /// </summary>
    public sealed class HoldOffsetLearner
    {
        /// <summary>Where learning starts: measured on 21 October 2026, Galaxy S23 Ultra, right hand.</summary>
        public const float DefaultOffsetDegrees = 42f;

        private const float PriorWeight = 3f;
        private const float MaxWeight = 30f;

        private double _sumSin, _sumCos;
        private float _weight;

        public HoldOffsetLearner() : this(DefaultOffsetDegrees, PriorWeight) { }

        /// <summary>Resumes from a saved state (see <see cref="OffsetDegrees"/> and <see cref="Weight"/>).</summary>
        public HoldOffsetLearner(float offsetDegrees, float weight)
        {
            if (float.IsNaN(offsetDegrees) || float.IsNaN(weight) || weight <= 0f)
            {
                offsetDegrees = DefaultOffsetDegrees;
                weight = PriorWeight;
            }
            weight = Math.Min(weight, MaxWeight);
            var rad = offsetDegrees * Math.PI / 180;
            _sumSin = Math.Sin(rad) * weight;
            _sumCos = Math.Cos(rad) * weight;
            _weight = weight;
        }

        /// <summary>The correction to take off a turn's peak to get the beacon's heading (degrees).</summary>
        public float OffsetDegrees => Normalize((float)(Math.Atan2(_sumSin, _sumCos) * 180 / Math.PI));

        /// <summary>How much evidence sits behind the offset; saved with it.</summary>
        public float Weight => _weight;

        /// <summary>
        /// One turn scored against where the tool turned out to be: how far the peak sat from the
        /// true heading (degrees, positive to the right). <paramref name="weight"/> lets a walk with
        /// several turns count as about one lesson rather than several.
        /// </summary>
        public void Observe(float errorDegrees, float weight = 1f)
        {
            if (float.IsNaN(errorDegrees) || float.IsInfinity(errorDegrees) || weight <= 0f) return;
            // Past a certain weight the newest lessons would stop counting; scale the old evidence
            // down instead so the offset keeps following the users.
            if (_weight + weight > MaxWeight)
            {
                var scale = (MaxWeight - weight) / _weight;
                _sumSin *= scale;
                _sumCos *= scale;
                _weight = MaxWeight - weight;
            }
            var rad = errorDegrees * Math.PI / 180;
            _sumSin += Math.Sin(rad) * weight;
            _sumCos += Math.Cos(rad) * weight;
            _weight += weight;
        }

        private static float Normalize(float degrees)
        {
            var d = degrees % 360f;
            if (d > 180f) d -= 360f;
            if (d <= -180f) d += 360f;
            return d;
        }
    }
}
