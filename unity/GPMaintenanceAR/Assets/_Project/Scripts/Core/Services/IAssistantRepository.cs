using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using GP.Core.Assistant;

namespace GP.Core.Services
{
    /// <summary>
    /// The person's private chats with the assistant (aiChats/{uid}) and the assistant's heartbeat
    /// (aiStatus/assistant). The phone writes only questions and its own chats; replies come from
    /// the assistant's account on the PC. The Firebase version lives in GP.Firebase; an in-memory
    /// version lets the chat run in the Editor.
    /// Writes don't wait for the server before they show: every watch below sees a question the
    /// moment it is written on the phone, offline too, and Firestore sends it when signal returns.
    /// </summary>
    public interface IAssistantRepository
    {
        /// <summary>The person's most recently used chats (up to 100), now and on every change. Dispose to stop.</summary>
        IDisposable WatchConversations(string uid, Action<IReadOnlyList<ConversationInfo>> onChanged, Action<Exception> onError);

        /// <summary>
        /// The latest messages of all the person's chats (up to 500), in no particular order, now and
        /// on every change (<see cref="AssistantChat.Group"/> sorts them into chats). The flag is true
        /// while the phone is offline and the list is what it had cached. Dispose to stop.
        /// </summary>
        IDisposable WatchMessages(string uid, Action<IReadOnlyList<ChatMessage>, bool> onChanged, Action<Exception> onError);

        /// <summary>What the assistant is doing for the person's latest question; null when nothing. Dispose to stop.</summary>
        IDisposable WatchLive(string uid, Action<LiveStep> onChanged, Action<Exception> onError);

        /// <summary>The assistant's heartbeat; null when it never wrote one. Dispose to stop.</summary>
        IDisposable WatchStatus(Action<AssistantStatus> onChanged, Action<Exception> onError);

        /// <summary>The name the person gave the assistant, or "" when they never chose one.</summary>
        Task<string> GetAssistantNameAsync(string uid);

        /// <summary>An id for a chat not saved yet, made on the phone, so the screen can open it before the write lands.</summary>
        string NewConversationId(string uid);

        /// <summary>Saves a new chat (named after the question, <see cref="AssistantChat.MakeTitle"/>) and its first question in one write.</summary>
        Task StartConversationAsync(string uid, string conversationId, string question);

        /// <summary>A question in an existing chat (<see cref="ChatMessage.LegacyConversationId"/> continues the earlier chat).</summary>
        Task AskAsync(string uid, string conversationId, string question);

        /// <summary>Deletes the chat's questions and replies, then the chat itself.</summary>
        Task DeleteConversationAsync(string uid, string conversationId);
    }
}
