using System;

namespace GP.Core.Ar
{
    /// <summary>
    /// Where the camera stands against the pin's circle: outside it, inside it, or so near its
    /// middle that an arrow to the middle would only spin. Remembered between looks, so that a
    /// hand swaying at either line doesn't flip the view; forgotten when the pin itself goes
    /// somewhere else, which is a circle the user has not walked into.
    /// </summary>
    internal sealed class PinReach
    {
        private bool _hadPin, _atTheMiddle, _loudOutside;
        private FloorPoint _pin;

        public bool InCircle { get; private set; }

        /// <summary>The arrow has something to point at: the circle from outside it, its middle (the best guess) from inside.</summary>
        public bool ArrowLeads { get; private set; }

        /// <summary>With a pin up: in its circle or with the tool heard loudly, the tool is within a few steps.</summary>
        public ArFinderStatus Shown => InCircle || _loudOutside ? ArFinderStatus.Close : ArFinderStatus.Guiding;

        /// <summary>
        /// <paramref name="distance"/> along the floor from the camera to the pin. <paramref name="loud"/>:
        /// the phone hears the tool within a few steps; <paramref name="touchedSpot"/>: the pin
        /// is where the phone touched the tool, which says more than any reading.
        /// </summary>
        public void Look(bool hasPin, FloorPoint pin, double? distance, double radius, bool loud, bool touchedSpot)
        {
            if (!hasPin || (_hadPin && pin.DistanceTo(_pin) > ArFinderTuning.CircleSlackMetres)) Forget();
            _hadPin = hasPin;
            _pin = pin;
            InCircle = hasPin && distance < radius + (InCircle ? ArFinderTuning.CircleSlackMetres : 0);
            // A spot the phone touched is exact, so its arrow leads all the way to its small circle.
            var stops = Math.Min(radius, ArFinderTuning.ArrowStopsMetres);
            _atTheMiddle = hasPin && distance < stops + (_atTheMiddle ? ArFinderTuning.CircleSlackMetres : 0);
            // Heard loudly from outside the circle, the tool is a few steps from the phone and
            // the circle's middle is not: the phone's own reading is the better guess.
            _loudOutside = hasPin && loud && !touchedSpot && !InCircle;
            ArrowLeads = hasPin && !_atTheMiddle && !_loudOutside;
        }

        public void Forget() => _hadPin = InCircle = _atTheMiddle = _loudOutside = ArrowLeads = false;
    }
}
