using System;

namespace GP.Core.Domain
{
    /// <summary>A technician's message about a tool's condition. Never edited once written.</summary>
    public sealed class ConditionNote
    {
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
    }
}
