using System;
using System.Globalization;
using GP.Core.Domain;

namespace GP.Core.Navigation
{
    /// <summary>
    /// How a receiver position is worded on the phone, for a worker walking in: where the tool is as
    /// seen from the doorway, and how fresh that is. Staleness and the confidence limits are the same
    /// as the dashboard's Tracking page (dashboard/src/tracking/position-text.ts), so the two never
    /// disagree about what is known; the phone only says it in fewer, plainer words (no receiver
    /// counts, no confidence labels, "tag" instead of "beacon").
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

        /// <summary>"just now", "40 seconds ago", "3 minutes ago", "2 hours ago", or "a while ago" without a time.</summary>
        public static string Ago(DateTime? atUtc, DateTime nowUtc)
        {
            if (!atUtc.HasValue) return "a while ago";
            // Halves round up, like Math.round in the dashboard (C# rounds them to even).
            var seconds = Math.Max(0, (int)Math.Round((nowUtc - atUtc.Value).TotalSeconds, MidpointRounding.AwayFromZero));
            if (seconds < 10) return "just now";
            if (seconds < 60) return $"{seconds} seconds ago";
            var minutes = (int)Math.Round(seconds / 60.0, MidpointRounding.AwayFromZero);
            if (minutes < 60) return minutes == 1 ? "1 minute ago" : $"{minutes} minutes ago";
            var hours = (int)Math.Round(minutes / 60.0, MidpointRounding.AwayFromZero);
            return hours == 1 ? "1 hour ago" : $"{hours} hours ago";
        }

        /// <summary>
        /// Where in the room, as someone standing in its doorway would say it: "About 1 m from the
        /// left wall, 1.5 m in from the door". Always to the half metre, which is as much as a person
        /// can hold in mind while walking and as much as the fix is good for. A vague fix only names
        /// the room, and an old one says it was the last seen spot.
        /// </summary>
        public static string Where(ToolPosition position, RoomPlan room, bool stale = false)
        {
            if (position == null) return "We don't know where it is yet";
            if (room == null || position.Confidence < RoughlyFrom)
                return stale ? $"Last seen somewhere in {RoomName(room)}" : $"Somewhere in {RoomName(room)}";

            // The service may place a tool a little outside the box; a wall is as far as it can be.
            var fromLeft = HalfMetres(Clamp(position.X - room.MinX, room.Width));
            var fromDoor = HalfMetres(Clamp(position.Z - room.MinZ, room.Depth));
            // "0 m from the wall" reads like a fault; at the wall is what it means.
            var left = fromLeft == 0f ? "at the left wall" : $"about {Metres(fromLeft)} from the left wall";
            var door = fromDoor == 0f ? "by the door wall" : $"{Metres(fromDoor)} in from the door";
            var where = $"{left}, {door}";
            return stale ? $"Last seen {where}" : char.ToUpperInvariant(where[0]) + where.Substring(1);
        }

        /// <summary>
        /// "In Workshop. Updated 20 seconds ago.", or why the position can't be trusted any more.
        /// <paramref name="offline"/>: the phone shows what it had cached, so an old time is the
        /// phone's doing, not the receivers'.
        /// </summary>
        public static string Detail(ToolPosition position, RoomPlan room, DateTime nowUtc, bool offline = false)
        {
            if (position == null)
                return offline
                    ? "You're offline, so we can't check where this tool is."
                    : "We can't find this tool right now. It may be outside the room, or its tag may need a new battery.";
            if (offline) return $"You're offline, so this may be out of date. Last seen {Ago(position.At, nowUtc)}.";
            if (IsStale(position, nowUtc))
                return position.At.HasValue
                    ? $"Last seen {Ago(position.At, nowUtc)}. It may have been taken out of {RoomName(room)}."
                    : "Still working out where it is.";
            var updated = $"Updated {Ago(position.At, nowUtc)}.";
            return room == null ? updated : $"In {RoomName(room)}. {updated}";
        }

        /// <summary>
        /// Where the person is, next to the tool: "You're about 3 m from it", "You're right by it",
        /// or why there is no line between the two dots yet. Phones are placed like tools (ADR 0007).
        /// Null when there is nothing worth saying, and the caller then shows no line.
        /// </summary>
        public static string YouAre(ToolPosition you, ToolPosition tool, DateTime nowUtc)
        {
            if (you == null) return "We can't see where you are yet. Keep the app open.";
            if (IsStale(you, nowUtc)) return $"We last saw you {Ago(you.At, nowUtc)}.";
            // No sentence for a rough fix: the map still draws the dot as an estimate, and saying
            // "we can't tell where you are" next to it read as a contradiction.
            if (you.Confidence < RoughlyFrom) return null;
            if (tool == null || IsStale(tool, nowUtc)) return "You're on the map. We can't see the tool right now.";
            // Placed, only not to a spot: the camera view still draws its circle, so "can't see the tool" would be untrue.
            if (tool.Confidence < RoughlyFrom) return "You're on the map. We can't tell where in the room the tool is yet.";
            if (tool.RoomId != you.RoomId) return "You're in a different room from the tool.";
            var metres = (float)Math.Sqrt((you.X - tool.X) * (you.X - tool.X) + (you.Z - tool.Z) * (you.Z - tool.Z));
            if (metres < 1.5f) return "You're right by it. Hold the phone next to the tool to check.";
            return $"You're about {Metres(HalfMetres(metres))} from it.";
        }

        // Never the room's id from the database: a worker has no use for "workshop-2".
        private static string RoomName(RoomPlan room) => string.IsNullOrEmpty(room?.Name) ? "the room" : room.Name;

        private static float HalfMetres(float value) => (float)Math.Round(value * 2f, MidpointRounding.AwayFromZero) / 2f;

        // "1 m", "1.5 m": the same on a phone set to a decimal comma.
        private static string Metres(float halfMetres) => halfMetres.ToString("0.#", CultureInfo.InvariantCulture) + " m";

        private static float Clamp(float value, float max) => Math.Min(Math.Max(0f, max), Math.Max(0f, value));
    }
}
