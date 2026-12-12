using System;
using System.Globalization;

namespace GP.Core.Ar
{
    /// <summary>
    /// Every sentence of the camera view, so the wording is tested and no screen makes up its own.
    /// Nothing here asks the user to stand still or turn on the spot: walking is all it takes.
    /// The headline says what is happening and the detail what to do, never the same thing twice,
    /// and neither names the hardware (receivers, beacons, signal numbers).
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
                case ArFinderStatus.NeedsCamera: return "Camera not allowed";
                case ArFinderStatus.Unavailable: return "Camera view not available";
                case ArFinderStatus.Guiding: return ToTheCircle(state);
                case ArFinderStatus.Close: return "Look around here";
                case ArFinderStatus.Found: return "You've reached it";
                case ArFinderStatus.NoPin:
                    switch (state.Issue)
                    {
                        case ArFinderIssue.ToolInOtherRoom: return "Wrong room";
                        case ArFinderIssue.ToolStale: return "Locating…";
                        case ArFinderIssue.CannotRead: return "Can't load the location";
                        default: return "Not on the map";
                    }
                case ArFinderStatus.LiningUp:
                    switch (state.Issue)
                    {
                        case ArFinderIssue.PhoneCannotBroadcast: return "Not available on this phone";
                        case ArFinderIssue.WaitingForReceivers: return "Finding you…";
                        case ArFinderIssue.CameraLost: return "The camera can't tell where it is";
                        default: return "Lining up the room";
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
                    return "Allow camera access in Settings.";
                case ArFinderStatus.Unavailable:
                    return "This phone can't run the camera view. Use the map instead.";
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
                                ? "It's in another room. Go there first."
                                : $"It's in {state.RoomName}. Go there first.";
                        case ArFinderIssue.ToolStale: return "Lost the tool's signal. Keep walking.";
                        case ArFinderIssue.CannotRead: return "Check your connection.";
                        default: return "Can't find this tool. It may be in another room, or its tag battery is flat.";
                    }
                case ArFinderStatus.LiningUp:
                    switch (state.Issue)
                    {
                        case ArFinderIssue.PhoneCannotBroadcast:
                            return "Your phone can't be shown on the map. Use the signal instead.";
                        case ArFinderIssue.WaitingForReceivers:
                            return "Keep the app open and keep walking.";
                        case ArFinderIssue.CameraLost:
                            return "It needs to see more of the room. It finds its place again as you walk on.";
                        default: return "Walk a few steps, any way you like. The pin appears as you go.";
                    }
                default: return string.Empty;
            }
        }

        /// <summary>
        /// The meter's words. Not metres: in the home room the same reading came from half a
        /// metre and from two metres in different searches (research note of 17 November, "The
        /// zone"). Loud is the one level that held, and it only says "within a few steps".
        /// </summary>
        public static string Signal(ArFinderState state)
        {
            if (state.Status == ArFinderStatus.Found) return "Right here";
            if (!state.Heard) return "Not heard";
            return state.Loud ? "Strong: within a few steps" : "Weak";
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
