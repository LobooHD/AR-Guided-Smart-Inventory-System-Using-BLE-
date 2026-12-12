using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using GP.Core.Domain;

namespace GP.Core.Assistant
{
    /// <summary>What to show under a question with no reply yet.</summary>
    public enum WaitKind
    {
        /// <summary>The assistant says what it is doing (<see cref="ChatWait.Text"/>).</summary>
        Step,

        /// <summary>Sent, nothing heard yet.</summary>
        Thinking,

        /// <summary>Not saved on the server yet because the phone is offline; it goes when signal returns.</summary>
        Offline,

        /// <summary>Too old: the assistant no longer answers it. Offer to ask again.</summary>
        Expired,
    }

    public sealed class ChatWait
    {
        public ChatWait(WaitKind kind, string text)
        {
            Kind = kind;
            Text = text;
        }

        public WaitKind Kind { get; }

        /// <summary>The line to show, in words.</summary>
        public string Text { get; }
    }

    /// <summary>
    /// A person's chats with the assistant: which chats there are and what each is called, the
    /// order to read them in, which questions still wait for a reply, whether the assistant is
    /// running, and every sentence the chat screen says. Pure, so it is unit tested; the screen only
    /// draws what these return. Same rules as the dashboard (assistant-model.ts, chat-model.ts).
    /// </summary>
    public static class AssistantChat
    {
        public const string DefaultAssistantName = "Shelfinder";
        public const string NewChatTitle = "New chat";

        /// <summary>The single chat from before there were several. It has no conversation document.</summary>
        public const string LegacyTitle = "Earlier chat";

        /// <summary>A new chat is named after its first question, cut to about this many characters.</summary>
        public const int TitleCut = 60;

        /// <summary>The assistant writes a heartbeat every 30 s; three missed ones mean it is not running.</summary>
        public static readonly TimeSpan HeartbeatStale = TimeSpan.FromSeconds(90);

        /// <summary>The assistant only answers a question that is at most this old.</summary>
        public static readonly TimeSpan QuestionExpires = TimeSpan.FromMinutes(10);

        /// <summary>A "what I'm doing" line older than this is left over from an answer that never came.</summary>
        public static readonly TimeSpan LiveStale = TimeSpan.FromMinutes(2);

        // ---------- the words ----------

        public const string Thinking = "Thinking…";
        public const string NoReply = "No reply.";
        public const string TryAgain = "Try again";
        public const string WaitingForConnection = "Waiting for connection";
        public const string AssistantOffline = "The assistant is offline. It will answer when it's back.";
        public const string AssistantStruggling = "The assistant is slow right now. It will answer as soon as it can.";
        public const string EmptyQuestion = "Type a question first.";
        public static readonly string TooLong = $"Keep the question under {ChatMessage.MaxQuestionLength} characters.";

        private static readonly Regex Whitespace = new Regex(@"\s+");
        private static readonly Regex TrailingPunctuation = new Regex(@"[\s.,;:!?،؛…-]+$");

        // ---------- questions ----------

        /// <summary>The question as it will be stored: trimmed, 1 to 2000 characters.</summary>
        /// <exception cref="ArgumentException">With a sentence for the person (no parameter name, so none is appended).</exception>
        public static string NormalizeQuestion(string text)
        {
            var trimmed = (text ?? string.Empty).Trim();
            if (trimmed.Length == 0) throw new ArgumentException(EmptyQuestion);
            if (trimmed.Length > ChatMessage.MaxQuestionLength) throw new ArgumentException(TooLong);
            return trimmed;
        }

        /// <summary>Whether the send button may be pressed for this text.</summary>
        public static bool CanSend(string text)
        {
            var trimmed = (text ?? string.Empty).Trim();
            return trimmed.Length > 0 && trimmed.Length <= ChatMessage.MaxQuestionLength;
        }

        /// <summary>A chat's name from its first question: one line, cut at a word boundary, never empty.</summary>
        public static string MakeTitle(string question)
        {
            var flat = Whitespace.Replace(question ?? string.Empty, " ").Trim();
            if (flat.Length == 0) return NewChatTitle;
            var points = CodePoints(flat);
            if (points.Count <= TitleCut) return flat;
            var head = string.Concat(points.Take(TitleCut + 1));
            var space = head.LastIndexOf(' ');
            // A word longer than half the title is cut where it stands rather than leaving a stub.
            var cut = space >= TitleCut / 2 ? head.Substring(0, space) : string.Concat(points.Take(TitleCut));
            return TrailingPunctuation.Replace(cut, string.Empty) + "…";
        }

        // Whole characters, so an emoji or other pair of UTF-16 units is never split in two.
        private static List<string> CodePoints(string text)
        {
            var points = new List<string>(text.Length);
            for (var i = 0; i < text.Length; i++)
            {
                if (char.IsHighSurrogate(text[i]) && i + 1 < text.Length && char.IsLowSurrogate(text[i + 1]))
                {
                    points.Add(text.Substring(i, 2));
                    i++;
                }
                else
                {
                    points.Add(text[i].ToString());
                }
            }
            return points;
        }

        // ---------- reading order and waiting ----------

        /// <summary>
        /// Messages in the order to read them: questions oldest first (one still being sent goes last),
        /// each followed by its reply. A reply whose question is gone is left out.
        /// </summary>
        public static IReadOnlyList<ChatMessage> Thread(IEnumerable<ChatMessage> messages)
        {
            var list = (messages ?? Enumerable.Empty<ChatMessage>()).Where(m => m != null).ToList();
            var replies = new Dictionary<string, ChatMessage>(StringComparer.Ordinal);
            foreach (var m in list)
            {
                if (m.Role == ChatRole.Assistant && !string.IsNullOrEmpty(m.ReplyTo)) replies[m.ReplyTo] = m;
            }
            var questions = list.Where(m => m.IsQuestion)
                .OrderBy(m => m.CreatedAt ?? DateTime.MaxValue)
                .ThenBy(m => m.Id, StringComparer.Ordinal);
            var ordered = new List<ChatMessage>(list.Count);
            foreach (var q in questions)
            {
                ordered.Add(q);
                if (replies.TryGetValue(q.Id, out var reply)) ordered.Add(reply);
            }
            return ordered;
        }

        /// <summary>The questions still waiting for a reply, in the order given.</summary>
        public static IReadOnlyList<ChatMessage> Unanswered(IEnumerable<ChatMessage> messages)
        {
            var list = (messages ?? Enumerable.Empty<ChatMessage>()).Where(m => m != null).ToList();
            var answered = new HashSet<string>(list.Where(m => m.Role == ChatRole.Assistant && m.ReplyTo != null).Select(m => m.ReplyTo), StringComparer.Ordinal);
            return list.Where(m => m.IsQuestion && !answered.Contains(m.Id)).ToList();
        }

        /// <summary>
        /// Every chat, most recently active first: the saved conversations, the earlier single chat if
        /// it has questions, and a chat whose document hasn't arrived yet. Replies left over from a
        /// deleted chat (no question) don't make a chat.
        /// </summary>
        public static IReadOnlyList<Conversation> Group(IEnumerable<ConversationInfo> docs, IEnumerable<ChatMessage> messages)
        {
            var byId = new Dictionary<string, List<ChatMessage>>(StringComparer.Ordinal);
            var order = new List<string>();
            foreach (var m in messages ?? Enumerable.Empty<ChatMessage>())
            {
                if (m == null) continue;
                if (!byId.TryGetValue(m.ConversationId, out var own))
                {
                    own = new List<ChatMessage>();
                    byId[m.ConversationId] = own;
                    order.Add(m.ConversationId);
                }
                own.Add(m);
            }

            var result = new List<Conversation>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var doc in docs ?? Enumerable.Empty<ConversationInfo>())
            {
                if (doc == null || !seen.Add(doc.Id)) continue;
                result.Add(Make(doc.Id, doc.Title, true, doc.UpdatedAt, false, byId));
            }
            foreach (var id in order)
            {
                if (seen.Contains(id)) continue;
                var first = Thread(byId[id]).FirstOrDefault(m => m.IsQuestion);
                if (first == null) continue;
                var legacy = id == ChatMessage.LegacyConversationId;
                result.Add(Make(id, legacy ? LegacyTitle : MakeTitle(first.Text), false, null, legacy, byId));
            }

            // Newest first; a chat still being written (no time yet) counts as now.
            return result
                .OrderByDescending(c => c.LastAt ?? DateTime.MaxValue)
                .ThenBy(c => c.Id, StringComparer.Ordinal)
                .ToList();
        }

        private static Conversation Make(string id, string title, bool hasDoc, DateTime? docTime, bool legacy, Dictionary<string, List<ChatMessage>> byId)
        {
            var own = byId.TryGetValue(id, out var list) ? list : new List<ChatMessage>();
            var ordered = Thread(own);
            // Null is "now" (a write on its way), so it beats every real time.
            var pending = hasDoc && docTime == null;
            DateTime? last = hasDoc ? docTime : null;
            foreach (var m in ordered)
            {
                if (m.CreatedAt == null) pending = true;
                else if (last == null || m.CreatedAt.Value > last.Value) last = m.CreatedAt;
            }
            return new Conversation(id, title, legacy, ordered, Unanswered(own), pending ? null : last);
        }

        /// <summary>The chat with that id, or null.</summary>
        public static Conversation Find(IEnumerable<Conversation> conversations, string id)
        {
            if (string.IsNullOrEmpty(id) || conversations == null) return null;
            return conversations.FirstOrDefault(c => c.Id == id);
        }

        /// <summary>
        /// True once a question with this text is in that chat, which happens as soon as Firestore has
        /// it on the phone (offline too), long before the server confirms it.
        /// </summary>
        public static bool HasQuestion(IEnumerable<ChatMessage> messages, string conversationId, string text)
        {
            if (messages == null || string.IsNullOrEmpty(conversationId) || text == null) return false;
            return messages.Any(m => m != null && m.IsQuestion && m.ConversationId == conversationId && m.Text == text);
        }

        // ---------- the assistant's state ----------

        /// <summary>Whether a question would be answered right now. A heartbeat still being written counts as fresh.</summary>
        public static AssistantAvailability Availability(AssistantStatus status, DateTime nowUtc)
        {
            if (status == null || status.State == AssistantState.Stopping) return AssistantAvailability.Offline;
            if (status.UpdatedAt.HasValue && nowUtc - status.UpdatedAt.Value > HeartbeatStale) return AssistantAvailability.Offline;
            switch (status.State)
            {
                case AssistantState.Busy: return AssistantAvailability.Busy;
                case AssistantState.Degraded: return AssistantAvailability.Degraded;
                default: return AssistantAvailability.Ready;
            }
        }

        /// <summary>The quiet line above the box when the assistant can't answer now, or null.</summary>
        public static string Notice(AssistantAvailability availability)
        {
            switch (availability)
            {
                case AssistantAvailability.Offline: return AssistantOffline;
                case AssistantAvailability.Degraded: return AssistantStruggling;
                default: return null;
            }
        }

        /// <summary>The assistant's current step for this question, or null when it is about another or left over.</summary>
        public static string LiveStepFor(string questionId, LiveStep live, DateTime nowUtc)
        {
            if (live == null || questionId == null || live.ReplyTo != questionId) return null;
            if (live.UpdatedAt.HasValue && nowUtc - live.UpdatedAt.Value > LiveStale) return null;
            return live.Step;
        }

        /// <summary>
        /// What to show under a question with no reply: waiting for signal (it isn't on the server yet
        /// and the phone is offline), the assistant's current step, plain thinking, or that it gave up.
        /// </summary>
        public static ChatWait Wait(ChatMessage question, LiveStep live, DateTime nowUtc, bool offline)
        {
            if (question == null) return new ChatWait(WaitKind.Thinking, Thinking);
            if (question.IsPending && offline) return new ChatWait(WaitKind.Offline, WaitingForConnection);
            var step = LiveStepFor(question.Id, live, nowUtc);
            if (step != null) return new ChatWait(WaitKind.Step, step);
            if (question.CreatedAt.HasValue && nowUtc - question.CreatedAt.Value > QuestionExpires)
                return new ChatWait(WaitKind.Expired, NoReply);
            return new ChatWait(WaitKind.Thinking, Thinking);
        }

        /// <summary>True when the phone holds questions it couldn't send yet because it is offline.</summary>
        public static bool WaitingForSignal(IEnumerable<ChatMessage> messages, bool offline) =>
            offline && messages != null && messages.Any(m => m != null && m.IsQuestion && m.IsPending);

        // ---------- the chat list and the empty chat ----------

        /// <summary>
        /// When a chat was last used, by calendar day in the person's time zone: "Today", "Yesterday",
        /// the weekday within a week, then "3 Dec" ("3 Dec 2025" in another year).
        /// </summary>
        public static string DayLabel(DateTime? whenUtc, DateTime nowUtc, TimeZoneInfo zone)
        {
            if (!whenUtc.HasValue) return "Today";
            zone = zone ?? TimeZoneInfo.Utc;
            var when = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(whenUtc.Value, DateTimeKind.Utc), zone).Date;
            var today = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(nowUtc, DateTimeKind.Utc), zone).Date;
            var days = (int)Math.Round((today - when).TotalDays);
            if (days <= 0) return "Today";
            if (days == 1) return "Yesterday";
            if (days < 7) return when.ToString("dddd", CultureInfo.InvariantCulture);
            return when.Year == today.Year
                ? when.ToString("d MMM", CultureInfo.InvariantCulture)
                : when.ToString("d MMM yyyy", CultureInfo.InvariantCulture);
        }

        /// <summary>The first word of the person's name, or "".</summary>
        public static string FirstName(string displayName)
        {
            var parts = (displayName ?? string.Empty).Split(new[] { ' ', '\t', '\n' }, StringSplitOptions.RemoveEmptyEntries);
            return parts.Length == 0 ? string.Empty : parts[0];
        }

        /// <summary>"Hi, Salem", or "Hi" without a name.</summary>
        public static string Greeting(string displayName)
        {
            var first = FirstName(displayName);
            return first.Length == 0 ? "Hi" : $"Hi, {first}";
        }

        /// <summary>Three questions to start a new chat with, for the person's role.</summary>
        public static IReadOnlyList<string> Suggestions(UserRole role)
        {
            if (role >= UserRole.Technician)
                return new[] { "Which checks need my review?", "Which tools need maintenance?", "Where is the drill?" };
            return new[] { "Where is the drill?", "Which tools should I avoid?", "What can you help me with?" };
        }

        /// <summary>The name the assistant goes by for this person: their own choice, else "Shelfinder".</summary>
        public static string AssistantName(string chosen)
        {
            var trimmed = (chosen ?? string.Empty).Trim();
            return trimmed.Length == 0 ? DefaultAssistantName : trimmed;
        }

        /// <summary>A short fingerprint of what the waiting lines show, so the screen redraws only when one changes.</summary>
        public static string WaitKey(IEnumerable<ChatMessage> waiting, LiveStep live, DateTime nowUtc, bool offline)
        {
            var key = new StringBuilder();
            foreach (var q in waiting ?? Enumerable.Empty<ChatMessage>())
            {
                var wait = Wait(q, live, nowUtc, offline);
                key.Append(q.Id).Append(':').Append((int)wait.Kind).Append(':').Append(wait.Text).Append('|');
            }
            return key.ToString();
        }
    }
}
