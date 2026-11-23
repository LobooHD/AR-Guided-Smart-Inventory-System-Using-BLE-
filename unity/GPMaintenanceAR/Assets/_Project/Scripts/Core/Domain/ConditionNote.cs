using System;

namespace GP.Core.Domain
{
    /// <summary>A technician's message about a tool's condition. Never edited once written.</summary>
    public sealed class ConditionNote
    {
        /// <summary>Same limit as firestore.rules and the dashboard.</summary>
        public const int MaxMessageLength = 500;

        public ConditionNote(string id, string authorName, EquipmentCondition condition, string message, DateTime? createdAt)
        {
            Id = id;
            AuthorName = authorName;
            Condition = condition;
            Message = message;
            CreatedAt = createdAt;
        }

        public string Id { get; }
        public string AuthorName { get; }
        public EquipmentCondition Condition { get; }
        public string Message { get; }
        public DateTime? CreatedAt { get; }

        /// <summary>
        /// The message as it will be stored: trimmed, 1 to <see cref="MaxMessageLength"/> characters.
        /// Every repository calls this, so the demo backend refuses what the server refuses.
        /// </summary>
        /// <exception cref="ArgumentException">
        /// With a message written for the user. No parameter name on purpose: it would be appended to
        /// Message ("Parameter name: message") and end up on screen.
        /// </exception>
        public static string NormalizeMessage(string message)
        {
            var trimmed = (message ?? string.Empty).Trim();
            if (trimmed.Length == 0)
                throw new ArgumentException("Write a short note first.");
            if (trimmed.Length > MaxMessageLength)
                throw new ArgumentException($"That note is too long. Keep it under {MaxMessageLength} characters.");
            return trimmed;
        }
    }
}
