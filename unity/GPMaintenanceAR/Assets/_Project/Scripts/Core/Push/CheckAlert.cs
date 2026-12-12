using System;
using System.Collections.Generic;
using System.Text;

namespace GP.Core.Push
{
    /// <summary>
    /// Navigation argument for the maintenance check screen: show one check that was already sent (its
    /// photo and the assistant's label) instead of taking a new photo. Equal when it is the same check.
    /// </summary>
    public sealed class OpenCheck : IEquatable<OpenCheck>
    {
        public OpenCheck(string inspectionId, string equipmentId)
        {
            InspectionId = inspectionId ?? string.Empty;
            EquipmentId = equipmentId ?? string.Empty;
        }

        /// <summary>The aiInspections document id.</summary>
        public string InspectionId { get; }

        /// <summary>The tool, for its name and instructions. May be empty; the check itself names it too.</summary>
        public string EquipmentId { get; }

        public bool Equals(OpenCheck other) =>
            other != null && other.InspectionId == InspectionId && other.EquipmentId == EquipmentId;

        public override bool Equals(object obj) => Equals(obj as OpenCheck);

        public override int GetHashCode() => StringComparer.Ordinal.GetHashCode(InspectionId) * 31 + StringComparer.Ordinal.GetHashCode(EquipmentId);
    }

    /// <summary>
    /// A "check needs a look" alert from the alert service (FCM). The message carries
    /// <c>data {kind: "check", inspectionId, equipmentId}</c> and a title and body for the phone's
    /// notification. Anything else (another kind, a missing or odd id) is not an alert this app opens.
    /// </summary>
    public sealed class CheckAlert
    {
        public const string Kind = "check";
        public const int TitleMax = 60;
        public const int BodyMax = 120;
        public const int MaxIdLength = 128;

        public const string FallbackTitle = "A check needs a look";
        public const string FallbackBody = "Tap to see the photo.";

        public CheckAlert(OpenCheck check, string title, string body, bool tapped)
        {
            Check = check;
            Title = title;
            Body = body;
            Tapped = tapped;
        }

        public OpenCheck Check { get; }

        /// <summary>One line, at most <see cref="TitleMax"/> characters, never empty.</summary>
        public string Title { get; }

        /// <summary>One line, at most <see cref="BodyMax"/> characters, never empty.</summary>
        public string Body { get; }

        /// <summary>True when the person tapped the phone's notification (the app may have been started by it).</summary>
        public bool Tapped { get; }

        /// <summary>The alert in a received message, or null when the message is not a check alert.</summary>
        public static CheckAlert FromMessage(IDictionary<string, string> data, string title, string body, bool tapped)
        {
            if (data == null) return null;
            if (!data.TryGetValue("kind", out var kind) || kind != Kind) return null;
            if (!data.TryGetValue("inspectionId", out var inspectionId) || !IsValidId(inspectionId)) return null;
            data.TryGetValue("equipmentId", out var equipmentId);
            if (!IsValidId(equipmentId)) equipmentId = string.Empty;

            var shownTitle = Line(title, TitleMax);
            var shownBody = Line(body, BodyMax);
            return new CheckAlert(new OpenCheck(inspectionId, equipmentId),
                shownTitle.Length == 0 ? FallbackTitle : shownTitle,
                shownBody.Length == 0 ? FallbackBody : shownBody,
                tapped);
        }

        /// <summary>A Firestore document id we are willing to open: no slash, no spaces, not "." or "..".</summary>
        public static bool IsValidId(string id)
        {
            if (string.IsNullOrEmpty(id) || id.Length > MaxIdLength || id == "." || id == "..") return false;
            foreach (var c in id)
                if (c == '/' || char.IsWhiteSpace(c) || char.IsControl(c)) return false;
            return true;
        }

        /// <summary>
        /// Text for one line of the banner: line breaks and runs of spaces become one space, and text
        /// longer than <paramref name="max"/> is cut with "…" (never in the middle of an emoji).
        /// </summary>
        public static string Line(string text, int max)
        {
            if (string.IsNullOrWhiteSpace(text) || max <= 0) return string.Empty;
            var line = new StringBuilder(text.Length);
            var space = false;
            foreach (var c in text)
            {
                if (char.IsWhiteSpace(c) || char.IsControl(c))
                {
                    space = line.Length > 0;
                    continue;
                }
                if (space) line.Append(' ');
                space = false;
                line.Append(c);
            }
            if (line.Length <= max) return line.ToString();

            var cut = max - 1;
            if (cut > 0 && char.IsHighSurrogate(line[cut - 1])) cut--;
            return line.ToString(0, cut).TrimEnd() + "…";
        }
    }
}
