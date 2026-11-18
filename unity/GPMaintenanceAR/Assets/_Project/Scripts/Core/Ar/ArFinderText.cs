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
                case ArFinderStatus.NeedsCamera: return "Camera not allowed";
                case ArFinderStatus.Unavailable: return "Camera view not available";
                case ArFinderStatus.Guiding: return ToTheCircle(state);
                case ArFinderStatus.Close: return "Look around here";
                case ArFinderStatus.Found: return "You've reached it";
                case ArFinderStatus.NoPin:
                    switch (state.Issue)
                    {
                        case ArFinderIssue.ToolInOtherRoom: return "In another room";
                        case ArFinderIssue.ToolVague: return "Somewhere in this room";
                        case ArFinderIssue.ToolStale: return "Last place is old";
                        case ArFinderIssue.CannotRead: return "Location unavailable";
                        default: return "Not placed by the receivers";
                    }
                case ArFinderStatus.LiningUp:
                    switch (state.Issue)
                    {
                        case ArFinderIssue.PhoneCannotBroadcast: return "Can't line up on this phone";
                        case ArFinderIssue.WaitingForReceivers: return "Waiting for the receivers";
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
                    return "Allow the camera for Shelfinder in the phone's settings to use this view. The room map works without it.";
                case ArFinderStatus.Unavailable:
                    return "This phone can't run the camera view. Use the room map instead.";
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
                                ? "The receivers place that tool in another room. Go there first."
                                : $"The receivers place that tool in {state.RoomName}. Go there first.";
                        case ArFinderIssue.ToolVague: return "The receivers can't say where yet. Follow the signal as you walk.";
                        case ArFinderIssue.ToolStale: return "The receivers haven't heard this tool for a while. Follow the signal as you walk.";
                        case ArFinderIssue.CannotRead: return "Couldn't load where the receivers place this tool. Check the phone's connection.";
                        default: return "The receivers haven't heard this tool's beacon. Follow the signal as you walk.";
                    }
                case ArFinderStatus.LiningUp:
                    switch (state.Issue)
                    {
                        case ArFinderIssue.PhoneCannotBroadcast:
                            return "This phone can't broadcast, so the receivers can't follow it. Use the room map instead.";
                        case ArFinderIssue.WaitingForReceivers:
                            return "The room's receivers haven't placed this phone yet. Keep the app open and walk on.";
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
