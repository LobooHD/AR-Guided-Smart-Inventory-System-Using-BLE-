using System;
using System.Globalization;
using GP.Core.Domain;

namespace GP.Core.Navigation
{
    /// <summary>
    /// How a receiver position is worded on the phone. Confidence, age and staleness use the same
    /// words and limits as the dashboard's Tracking page (dashboard/src/tracking/position-text.ts),
    /// so the two never disagree; the doorway sentence is the phone's own, for someone walking in.
    /// </summary>
    public static class RoomPositionText
    {
        /// <summary>Older than this, the receivers may be off or the tool left the room.</summary>
        public static readonly TimeSpan StaleAfter = TimeSpan.FromMinutes(2);

        /// <summary>Under this the service can only say which room.</summary>
        public const float RoughlyFrom = 0.3f;

        public const float SureFrom = 0.7f;

        public static string ConfidenceWord(float confidence) =>
            confidence >= SureFrom ? "Sure" : confidence >= RoughlyFrom ? "Roughly" : "Somewhere in the room";

        public static bool IsStale(ToolPosition position, DateTime nowUtc) =>
            position?.At == null || nowUtc - position.At.Value > StaleAfter;

        /// <summary>"just now", "40 s ago", "3 min ago", "2 h ago", or "unknown" without a time.</summary>
        public static string Ago(DateTime? atUtc, DateTime nowUtc)
        {
            if (!atUtc.HasValue) return "unknown";
            // Halves round up, like Math.round in the dashboard (C# rounds them to even).
            var seconds = Math.Max(0, (int)Math.Round((nowUtc - atUtc.Value).TotalSeconds, MidpointRounding.AwayFromZero));
            if (seconds < 10) return "just now";
            if (seconds < 60) return $"{seconds} s ago";
            var minutes = (int)Math.Round(seconds / 60.0, MidpointRounding.AwayFromZero);
            if (minutes < 60) return $"{minutes} min ago";
            return $"{(int)Math.Round(minutes / 60.0, MidpointRounding.AwayFromZero)} h ago";
        }

        /// <summary>
        /// Where in the room, as someone standing in its doorway would say it: "About 1.2 m from the
        /// left wall, 1.6 m in from the door". Only as exact as the fix: a rough one is said to the
        /// half metre, a vague one only names the room, and an old one says it was the last seen spot.
        /// </summary>
        public static string Where(ToolPosition position, RoomPlan room, bool stale = false)
        {
            if (position == null) return "Not placed by the receivers yet";
            var name = RoomName(position, room);
            if (room == null || position.Confidence < RoughlyFrom) return stale ? $"Last seen somewhere in {name}" : $"Somewhere in {name}";

            // The service may place a tool a little outside the box; a wall is as far as it can be.
            var fromLeft = Clamp(position.X - room.MinX, room.Width);
            var fromDoor = Clamp(position.Z - room.MinZ, room.Depth);
            var sure = position.Confidence >= SureFrom;
            var where = string.Format(CultureInfo.InvariantCulture, "{0} m from the left wall, {1} m in from the door",
                Metres(fromLeft, sure), Metres(fromDoor, sure));
            return stale ? $"Last seen about {where}" : $"About {where}";
        }

        /// <summary>
        /// "Workshop · Sure · 4 receivers · 20 s ago", or why the position can't be trusted any more.
        /// <paramref name="offline"/>: the phone shows what it had cached, so an old time is the
        /// phone's doing, not the receivers'.
        /// </summary>
        public static string Detail(ToolPosition position, RoomPlan room, DateTime nowUtc, bool offline = false)
        {
            if (position == null)
                return offline
                    ? "The phone is offline, so it can't check where the receivers place this tool."
                    : "The receivers haven't heard this tool's beacon. It may be outside the room, or its battery is flat.";
            var name = RoomName(position, room);
            if (offline) return $"The phone is offline: this is where the receivers placed it {Ago(position.At, nowUtc)}.";
            if (IsStale(position, nowUtc))
                return position.At.HasValue
                    ? $"Last heard {Ago(position.At, nowUtc)}: the receivers may be off, or the tool has left {name}."
                    : "Waiting for the receivers' first update.";
            // A vague fix already says "somewhere in the room" above, and without the plan there is no confidence to show on it.
            var parts = room != null && position.Confidence >= RoughlyFrom
                ? new[] { name, ConfidenceWord(position.Confidence), Receivers(position.Receivers), Ago(position.At, nowUtc) }
                : new[] { name, Receivers(position.Receivers), Ago(position.At, nowUtc) };
            return string.Join(" · ", parts);
        }

        /// <summary>
        /// Where the person is, next to the tool: "You're about 3.2 m from it", "You're right by it",
        /// or why there is no line between the two dots yet. Phones are placed like tools (ADR 0007).
        /// </summary>
        public static string YouAre(ToolPosition you, ToolPosition tool, DateTime nowUtc)
        {
            if (you == null) return "You're not on the map yet: the receivers haven't heard this phone.";
            if (IsStale(you, nowUtc)) return $"You were last placed {Ago(you.At, nowUtc)}.";
            if (you.Confidence < RoughlyFrom) return "You're somewhere in the room; the receivers can't say where yet.";
            if (tool == null || IsStale(tool, nowUtc)) return "You're on the map; the tool isn't placed right now.";
            // Placed, only not to a spot: the camera view still draws its circle, so "isn't placed" would be untrue.
            if (tool.Confidence < RoughlyFrom) return "You're on the map; the receivers can't say where in the room the tool is yet.";
            if (tool.RoomId != you.RoomId) return "You're in another room from the tool.";
            var metres = (float)Math.Sqrt((you.X - tool.X) * (you.X - tool.X) + (you.Z - tool.Z) * (you.Z - tool.Z));
            if (metres < 1.5f) return "You're right by it. Hold the phone next to the tool to confirm.";
            return string.Format(CultureInfo.InvariantCulture, "You're about {0} m from it.", Metres(metres, you.Confidence >= SureFrom && tool.Confidence >= SureFrom));
        }

        private static string RoomName(ToolPosition position, RoomPlan room) =>
            room?.Name ?? (string.IsNullOrEmpty(position.RoomId) ? "the room" : position.RoomId);

        private static string Receivers(int count) => count == 1 ? "1 receiver" : $"{count} receivers";

        // A sure fix to 0.1 m, a rough one to the half metre: "1.2" or "1.0".
        private static string Metres(float value, bool sure) =>
            (sure ? value : (float)Math.Round(value * 2f, MidpointRounding.AwayFromZero) / 2f).ToString("0.0", CultureInfo.InvariantCulture);

        private static float Clamp(float value, float max) => Math.Min(Math.Max(0f, max), Math.Max(0f, value));
    }
}
