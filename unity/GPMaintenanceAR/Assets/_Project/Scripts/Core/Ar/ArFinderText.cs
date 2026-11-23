using System;
using System.Globalization;

namespace GP.Core.Ar
{
    /// <summary>
    /// Every sentence of the camera view, so the wording is tested and no screen makes up its own.
    /// Nothing here asks the user to stand still or turn on the spot: walking is all it takes.
    /// </summary>
    public static class ArFinderText
    {
        // Past this to either side, "left" or "right" is a coin toss.
        private const double BehindDegrees = 135;

        public static string Headline(ArFinderState state)
        {
            switch (state.Status)
            {
                case ArFinderStatus.Starting: return "Starting the camera…";
                case ArFinderStatus.NeedsCamera: return "The camera is off for Shelfinder";
                case ArFinderStatus.Unavailable: return "Camera view doesn't work on this phone";
                case ArFinderStatus.Guiding: return ToTheCircle(state);
                case ArFinderStatus.Close: return "Look around here";
                case ArFinderStatus.Found: return "You've reached it";
                case ArFinderStatus.NoPin:
                    switch (state.Issue)
                    {
                        case ArFinderIssue.ToolInOtherRoom: return "In another room";
                        case ArFinderIssue.ToolStale: return "Last seen a while ago";
                        case ArFinderIssue.CannotRead: return "Can't show where it is";
                        default: return "We don't know where it is yet";
                    }
                case ArFinderStatus.LiningUp:
                    switch (state.Issue)
                    {
                        case ArFinderIssue.PhoneCannotBroadcast: return "Camera view doesn't work on this phone";
                        case ArFinderIssue.WaitingForReceivers: return "Getting ready";
                        case ArFinderIssue.CameraLost: return "The camera lost its place";
                        default: return "Getting ready";
                    }
                default: return string.Empty;
            }
        }

        public static string Detail(ArFinderState state)
        {
            switch (state.Status)
            {
                case ArFinderStatus.Starting: return "This takes a few seconds.";
                case ArFinderStatus.NeedsCamera:
                    return "Allow the camera to use this view. The map works without it.";
                case ArFinderStatus.Unavailable:
                    return "Use the map instead.";
                case ArFinderStatus.Guiding:
                    return "Follow the arrow to the circle. The tool is most likely inside it.";
                case ArFinderStatus.Close:
                    return state.ArrowLeads ? "The tool is most likely within a few steps. The arrow points at the best guess."
                        : "The tool is most likely within a few steps of you. Hold the phone to it when you find it.";
                case ArFinderStatus.Found:
                    return "The phone is right at the tool.";
                case ArFinderStatus.NoPin:
                    switch (state.Issue)
                    {
                        case ArFinderIssue.ToolInOtherRoom:
                            return string.IsNullOrEmpty(state.RoomName)
                                ? "It looks like it's in another room. Go there first."
                                : $"It looks like it's in {state.RoomName}. Go there first.";
                        case ArFinderIssue.ToolStale: return "We haven't picked it up for a while. Watch the signal below as you walk.";
                        case ArFinderIssue.CannotRead: return "Check the phone's internet.";
                        default: return "Walk around slowly and watch the signal below.";
                    }
                case ArFinderStatus.LiningUp:
                    switch (state.Issue)
                    {
                        case ArFinderIssue.PhoneCannotBroadcast:
                            return "This phone can't be followed around the room. Use the map instead.";
                        case ArFinderIssue.WaitingForReceivers:
                            return "Keep the app open and keep walking.";
                        case ArFinderIssue.CameraLost:
                            return "It needs to see more of the room. It finds its place as you walk on.";
                        default: return "Walk a few steps in any direction. This takes a moment.";
                    }
                default: return string.Empty;
            }
        }

        /// <summary>
        /// The meter's words. Not metres: in the home room the same reading came from half a
        /// metre and from two metres in different searches (research note of 17 November, "The
        /// zone"). Loud is the one level that held, and it only says "within a few steps". A quiet
        /// reading says no more than "not close yet", and none at all "not nearby".
        /// </summary>
        public static string Signal(ArFinderState state)
        {
            if (state.Status == ArFinderStatus.Found) return "Right here";
            if (!state.Heard) return "Not nearby";
            return state.Loud ? "Within a few steps" : "Not close yet";
        }

        /// <summary>Which side the circle is on while the arrow leads to it and it is outside the camera's view, else null.</summary>
        public static string SideHint(ArFinderState state, double halfViewDegrees = 25)
        {
            if (!state.HasPin || !state.BearingDegrees.HasValue || state.Status != ArFinderStatus.Guiding) return null;
            var bearing = state.BearingDegrees.Value;
            if (double.IsNaN(bearing) || Math.Abs(bearing) <= halfViewDegrees) return null;
            if (Math.Abs(bearing) > BehindDegrees) return "The circle is behind you";
            return bearing > 0 ? "The circle is to your right" : "The circle is to your left";
        }

        // To the circle's line, not its middle: the promise is the circle, and the middle only the best guess in it.
        // To the half metre: the pin itself is only good to a metre or two.
        private static string ToTheCircle(ArFinderState state)
        {
            var metres = state.DistanceMetres - state.PinRadiusMetres;
            if (!metres.HasValue || double.IsNaN(metres.Value) || double.IsInfinity(metres.Value)) return "Follow the arrow";
            var rounded = Math.Round(metres.Value * 2, MidpointRounding.AwayFromZero) / 2;
            if (double.IsInfinity(rounded)) return "Follow the arrow";
            return string.Format(CultureInfo.InvariantCulture, "About {0:0.#} m to the circle", Math.Max(0.5, rounded));
        }
    }
}
