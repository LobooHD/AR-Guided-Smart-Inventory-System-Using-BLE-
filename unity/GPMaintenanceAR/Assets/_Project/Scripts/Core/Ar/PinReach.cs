using System;

namespace GP.Core.Ar
{
    /// <summary>
    /// Where the camera stands against the pin's circle: outside it, inside it, or so near its
    /// middle that an arrow to the middle would only spin. Remembered between looks, so that a
    /// hand swaying at either line doesn't flip the view.
    /// </summary>
    internal sealed class PinReach
    {
        private bool _atTheMiddle;

        public bool InCircle { get; private set; }

        /// <summary>The arrow has something to point at: the circle from outside it, its middle (the best guess) from inside.</summary>
        public bool ArrowLeads { get; private set; }

        /// <summary><paramref name="distance"/> along the floor from the camera to the pin; null without a pin.</summary>
        public void Look(bool hasPin, double? distance, double radius)
        {
            InCircle = hasPin && distance < radius + (InCircle ? ArFinderTuning.CircleSlackMetres : 0);
            // A spot the phone touched is exact, so its arrow leads all the way to its small circle.
            var stops = Math.Min(radius, ArFinderTuning.ArrowStopsMetres);
            _atTheMiddle = hasPin && distance < stops + (_atTheMiddle ? ArFinderTuning.CircleSlackMetres : 0);
            ArrowLeads = hasPin && !_atTheMiddle;
        }

        /// <summary>With a pin up. A loud signal says "within a few steps", which a spot the phone touched says better.</summary>
        public ArFinderStatus Shown(bool loud, bool touchedSpot) =>
            InCircle || (loud && !touchedSpot) ? ArFinderStatus.Close : ArFinderStatus.Guiding;

        public void Forget() => InCircle = _atTheMiddle = ArrowLeads = false;
    }
}
