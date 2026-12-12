using System;
using System.Collections.Generic;

namespace GP.Core.Assistant
{
    public enum ChatRole
    {
        User,
        Assistant,
    }

    /// <summary>
    /// One message of a person's private chat with the assistant (aiChats/{uid}/messages): a question
    /// the person wrote, or the assistant's reply to one ("reply-&lt;questionId&gt;"). Never edited.
    /// Mirrors firebase/firestore.rules and the dashboard's assistant-model.ts.
    /// </summary>
    public sealed class ChatMessage
    {
        /// <summary>Same limits as firestore.rules.</summary>
        public const int MaxQuestionLength = 2000;
        public const int MaxReplyLength = 4000;

        /// <summary>Messages from before there were several chats carry no conversationId; they read as this one.</summary>
        public const string LegacyConversationId = "main";

        /// <summary>The assistant's reply to question q has the id "reply-q".</summary>
        public const string ReplyIdPrefix = "reply-";

        public ChatMessage(string id, ChatRole role, string text, string replyTo, DateTime? createdAt, string conversationId, bool isPending)
        {
            Id = id ?? string.Empty;
            Role = role;
            Text = text ?? string.Empty;
            ReplyTo = role == ChatRole.Assistant ? replyTo : null;
            CreatedAt = createdAt;
            ConversationId = string.IsNullOrEmpty(conversationId) ? LegacyConversationId : conversationId;
            IsPending = isPending;
        }

        public string Id { get; }
        public ChatRole Role { get; }

        /// <summary>A question as typed; a reply in the small Markdown that <see cref="ChatMarkdown"/> reads.</summary>
        public string Text { get; }

        /// <summary>Replies only: the question answered. Null for questions.</summary>
        public string ReplyTo { get; }

        /// <summary>UTC. Null while the server time has not arrived yet (the write is still on its way).</summary>
        public DateTime? CreatedAt { get; }

        /// <summary>The chat it belongs to; <see cref="LegacyConversationId"/> for the earlier single chat.</summary>
        public string ConversationId { get; }

        /// <summary>True while this phone wrote it and the server has not confirmed it (offline, or just sent).</summary>
        public bool IsPending { get; }

        public bool IsQuestion => Role == ChatRole.User;

        /// <summary>Null for a document that is not a usable message (unknown role, no text).</summary>
        public static ChatMessage FromFields(string id, string role, string text, string replyTo, DateTime? createdAt, string conversationId, bool isPending)
        {
            ChatRole parsed;
            if (role == "user") parsed = ChatRole.User;
            else if (role == "assistant") parsed = ChatRole.Assistant;
            else return null;
            if (string.IsNullOrWhiteSpace(text)) return null;
            return new ChatMessage(id, parsed, text, replyTo, createdAt, conversationId, isPending);
        }
    }

    /// <summary>A saved chat (aiChats/{uid}/conversations/{id}): its name and when it was last used.</summary>
    public sealed class ConversationInfo
    {
        /// <summary>Same limit as firestore.rules.</summary>
        public const int MaxTitleLength = 80;

        public ConversationInfo(string id, string title, DateTime? createdAt, DateTime? updatedAt)
        {
            Id = id ?? string.Empty;
            Title = title ?? string.Empty;
            CreatedAt = createdAt;
            UpdatedAt = updatedAt;
        }

        public string Id { get; }
        public string Title { get; }

        /// <summary>UTC; null while the write is on its way.</summary>
        public DateTime? CreatedAt { get; }
        public DateTime? UpdatedAt { get; }

        /// <summary>Null for a document without a usable title.</summary>
        public static ConversationInfo FromFields(string id, string title, DateTime? createdAt, DateTime? updatedAt)
        {
            if (string.IsNullOrWhiteSpace(title)) return null;
            var trimmed = title.Trim();
            if (trimmed.Length > MaxTitleLength) trimmed = trimmed.Substring(0, MaxTitleLength);
            return new ConversationInfo(id, trimmed, createdAt, updatedAt);
        }
    }

    /// <summary>One chat as the screen shows it: built by <see cref="AssistantChat.Group"/>.</summary>
    public sealed class Conversation
    {
        public Conversation(string id, string title, bool isLegacy, IReadOnlyList<ChatMessage> messages, IReadOnlyList<ChatMessage> waiting, DateTime? lastAt)
        {
            Id = id;
            Title = title;
            IsLegacy = isLegacy;
            Messages = messages;
            Waiting = waiting;
            LastAt = lastAt;
        }

        public string Id { get; }
        public string Title { get; }

        /// <summary>The earlier single chat ("Earlier chat"): it has no conversation document.</summary>
        public bool IsLegacy { get; }

        /// <summary>Questions and replies in reading order (<see cref="AssistantChat.Thread"/>).</summary>
        public IReadOnlyList<ChatMessage> Messages { get; }

        /// <summary>Questions with no reply yet.</summary>
        public IReadOnlyList<ChatMessage> Waiting { get; }

        /// <summary>UTC of the latest activity; null while a write is still on its way (counts as now).</summary>
        public DateTime? LastAt { get; }
    }

    /// <summary>What the assistant is doing for a question (aiChats/{uid}/live/now): "Looking up the drill".</summary>
    public sealed class LiveStep
    {
        public LiveStep(string replyTo, string step, DateTime? updatedAt)
        {
            ReplyTo = replyTo;
            Step = step;
            UpdatedAt = updatedAt;
        }

        public string ReplyTo { get; }
        public string Step { get; }
        public DateTime? UpdatedAt { get; }

        public static LiveStep FromFields(string replyTo, string step, DateTime? updatedAt)
        {
            if (string.IsNullOrEmpty(replyTo) || string.IsNullOrWhiteSpace(step)) return null;
            return new LiveStep(replyTo, step.Trim(), updatedAt);
        }
    }

    /// <summary>What the assistant's heartbeat (aiStatus/assistant) says it is doing.</summary>
    public enum AssistantState
    {
        Ready,
        Busy,
        Degraded,
        Stopping,
    }

    /// <summary>Whether a question would be answered now. Degraded: running, but its model isn't answering.</summary>
    public enum AssistantAvailability
    {
        Ready,
        Busy,
        Degraded,
        Offline,
    }

    public sealed class AssistantStatus
    {
        public AssistantStatus(AssistantState state, DateTime? updatedAt)
        {
            State = state;
            UpdatedAt = updatedAt;
        }

        public AssistantState State { get; }

        /// <summary>UTC of the last heartbeat.</summary>
        public DateTime? UpdatedAt { get; }

        /// <summary>Null for an unknown state, which counts as not running.</summary>
        public static AssistantStatus FromFields(string state, DateTime? updatedAt)
        {
            switch (state)
            {
                case "ready": return new AssistantStatus(AssistantState.Ready, updatedAt);
                case "busy": return new AssistantStatus(AssistantState.Busy, updatedAt);
                case "degraded": return new AssistantStatus(AssistantState.Degraded, updatedAt);
                case "stopping": return new AssistantStatus(AssistantState.Stopping, updatedAt);
                default: return null;
            }
        }
    }
}
