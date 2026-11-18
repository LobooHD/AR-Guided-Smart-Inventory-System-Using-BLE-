using System;
using GP.Core.Domain;
using GP.Core.Navigation;

namespace GP.Core.Ar
{
    /// <summary>
    /// Whether the receivers' place for a tool is good enough to stand a pin on, and how big the
    /// pin's circle has to be to stay honest.
    /// </summary>
    public static class ToolPin
    {
        /// <summary>The circle around a spot the phone itself touched, metres: nothing here is more exact than that.</summary>
        public const double SmallestRadiusMetres = 0.5;
        public const double LargestRadiusMetres = 4.0;

        /// <summary>A tool that carries a pin keeps it down to this much under the line for "roughly".</summary>
        public const float VagueSlack = 0.05f;

        /// <summary>
        /// Why this position can't carry a pin, or None when it can. <paramref name="carriesPin"/>:
        /// it could at the last look, so a confidence that hovers around the line doesn't make
        /// the pin come and go with every document.
        /// </summary>
        public static ArFinderIssue Check(ToolPosition tool, ToolPosition phone, DateTime nowUtc, bool carriesPin = false)
        {
            if (tool == null) return ArFinderIssue.ToolNotPlaced;
            if (RoomPositionText.IsStale(tool, nowUtc)) return ArFinderIssue.ToolStale;
            // Only a phone the receivers place right now is known to be in a room at all.
            if (phone != null && !RoomPositionText.IsStale(phone, nowUtc)
                && !string.IsNullOrEmpty(phone.RoomId) && !string.IsNullOrEmpty(tool.RoomId) && phone.RoomId != tool.RoomId)
                return ArFinderIssue.ToolInOtherRoom;
            if (tool.Confidence < RoomPositionText.RoughlyFrom - (carriesPin ? VagueSlack : 0f)) return ArFinderIssue.ToolVague;
            return ArFinderIssue.None;
        }

        /// <summary>
        /// How far off the receivers' place for the tool itself is likely to be, metres, from its
        /// confidence. UNVERIFIED as a formula: it joins the two figures measured in the home room
        /// on 28 October (0.25 to 0.5 m for a sure fix in the middle, about 2 m at the far end where
        /// the confidence is low) with a straight line.
        /// </summary>
        public static double ToolSigma(double confidence)
        {
            var sureness = Math.Min(1.0, Math.Max(0.0, (confidence - RoomPositionText.RoughlyFrom) / (1.0 - RoomPositionText.RoughlyFrom)));
            return 1.5 - 1.1 * sureness;
        }

        /// <summary>
        /// How far off the line-up may be at the tool for a pin to go up, with the tool at least
        /// <paramref name="awayMetres"/> from the camera (not a number when the camera has no
        /// place): tight next to it, looser from across the room, where the pin only has to show
        /// the way.
        /// </summary>
        public static double GoesUpWithin(double awayMetres)
        {
            if (double.IsNaN(awayMetres)) return ArFinderTuning.PinNearMetres;
            return Math.Min(ArFinderTuning.PinFromMetres, Math.Max(ArFinderTuning.PinNearMetres, ArFinderTuning.PinShareOfTheWay * awayMetres));
        }

        /// <summary>
        /// Whether a pin stands, with the line-up likely this far off at the tool and the camera
        /// <paramref name="awayMetres"/> from where the pin would be drawn. The way to it is
        /// counted short by the likely error: a pin thrown across the room by a wrong turn would
        /// otherwise loosen its own rule, with the user standing at the tool. How near the user
        /// stands only counts for a pin to go up: one that is up stays while they walk to it,
        /// which is also when the line-up gets better.
        /// </summary>
        public static bool Stands(bool isUp, double sigmaAtToolMetres, double awayMetres) =>
            sigmaAtToolMetres <= (isUp ? ArFinderTuning.PinUntilMetres : GoesUpWithin(awayMetres - sigmaAtToolMetres));

        /// <summary>
        /// The circle around a pin the receivers placed: the room's line-up and the tool's own
        /// place, each as likely to be off as the other says, and never less than the recorded
        /// searches say a pin is good for.
        /// </summary>
        public static double Radius(double alignmentSigma, double toolSigma)
        {
            var both = Math.Sqrt(alignmentSigma * alignmentSigma + toolSigma * toolSigma);
            return Math.Min(LargestRadiusMetres, Math.Max(ArFinderTuning.ZoneMetres, both));
        }
    }
}
