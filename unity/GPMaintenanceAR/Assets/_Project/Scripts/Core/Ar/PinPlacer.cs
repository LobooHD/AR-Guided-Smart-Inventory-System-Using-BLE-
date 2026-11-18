using System;
using GP.Core.Domain;

namespace GP.Core.Ar
{
    /// <summary>
    /// Where the pin stands, if one does. It remembers two things between looks: that a pin is up
    /// (so it doesn't flicker while the line-up hovers around "good enough"), and the spot where
    /// the phone was held against the tool, which beats anything the receivers say.
    /// </summary>
    internal sealed class PinPlacer
    {
        private bool _up;
        private FloorPoint? _reached;
        private ToolPosition _toolWhenReached;

        public bool HasPin { get; private set; }

        /// <summary>On the AR session's floor plan.</summary>
        public FloorPoint Pin { get; private set; }
        public double RadiusMetres { get; private set; }

        /// <summary>The pin is the spot the phone touched, not one the receivers placed.</summary>
        public bool IsTouchedSpot => _reached.HasValue;

        /// <summary>How far off the line-up may be at the tool, metres; infinite while that can't be said.</summary>
        public double SigmaAtTool { get; private set; } = double.PositiveInfinity;

        /// <summary>
        /// The phone is held against the tool here (the camera's spot on its current path), while
        /// the receivers place the tool at <paramref name="tool"/> (null when they don't).
        /// </summary>
        public void Reached(FloorPoint session, ToolPosition tool)
        {
            _reached = session;
            _toolWhenReached = tool;
        }

        /// <summary>
        /// Where the receivers place the tool now. The touched spot holds only while the tool
        /// stays put: placed in another room, or well away from where it was placed at the
        /// touch, it has been carried off and the touched spot would lead to an empty shelf.
        /// </summary>
        public void ToolNow(ToolPosition tool)
        {
            if (!_reached.HasValue || tool == null) return;
            if (_toolWhenReached == null)
            {
                _toolWhenReached = tool;
                return;
            }
            var dx = tool.X - _toolWhenReached.X;
            var dz = tool.Z - _toolWhenReached.Z;
            if (tool.RoomId != _toolWhenReached.RoomId || dx * dx + dz * dz > ArFinderTuning.MovedMetres * ArFinderTuning.MovedMetres)
                _reached = null;
        }

        /// <summary>The camera's path broke: spots on the old one mean nothing on the new.</summary>
        public void Forget()
        {
            _up = false;
            _reached = null;
            _toolWhenReached = null;
            HasPin = false;
            SigmaAtTool = double.PositiveInfinity;
        }

        /// <summary>
        /// 0 to 1, for the bar shown while lining up: a third for the track arriving and the first
        /// few spots, the rest for the walk getting long enough that the pin's circle is worth
        /// showing. Measured against what a pin next to the user needs, wherever they stand: a
        /// bar that ran back as they walked towards the tool would say the walk was undoing itself.
        /// </summary>
        public double LineUpProgress(AlignmentEstimate estimate, int fits)
        {
            if (estimate == null) return 0.3 * Math.Min(1.0, fits / 8.0);
            if (double.IsInfinity(SigmaAtTool)) return 1.0;
            return 0.3 + 0.7 * Math.Min(1.0, ArFinderTuning.PinNearMetres / Math.Max(ArFinderTuning.PinNearMetres, SigmaAtTool));
        }

        /// <summary>
        /// <paramref name="tool"/> is null when the receivers' place for it can't carry a pin;
        /// <paramref name="camera"/> is null while the camera has no place on its path.
        /// </summary>
        public void Place(AlignmentEstimate estimate, ToolPosition tool, FloorPoint? camera)
        {
            HasPin = false;
            SigmaAtTool = double.PositiveInfinity;
            if (_reached.HasValue)
            {
                HasPin = true;
                Pin = _reached.Value;
                RadiusMetres = ToolPin.SmallestRadiusMetres;
                return;
            }
            if (estimate == null)
            {
                _up = false;
                return;
            }
            // A tool that can't carry a pin for one document doesn't undo the line-up: when the
            // tool is back, the pin is as up as it was.
            if (tool == null) return;
            var spot = new FloorPoint(tool.X, tool.Z);
            SigmaAtTool = estimate.SigmaAt(spot);
            var pin = estimate.Alignment.ToSession(spot);
            _up = ToolPin.Stands(_up, SigmaAtTool, camera.HasValue ? camera.Value.DistanceTo(pin) : double.NaN);
            if (!_up) return;
            HasPin = true;
            Pin = pin;
            RadiusMetres = ToolPin.Radius(SigmaAtTool, ToolPin.ToolSigma(tool.Confidence));
        }
    }
}
