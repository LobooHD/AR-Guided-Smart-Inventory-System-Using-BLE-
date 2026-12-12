using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using GP.Core.Assistant;
using GP.Core.Services;

namespace GP.Infrastructure.Demo
{
    /// <summary>
    /// The assistant's chat without a backend, for trying the chat screen in the Editor. There is no
    /// assistant here: a second after each question it says "Looking up..." and a second later answers
    /// with a canned reply that uses every bit of Markdown the real one writes.
    /// </summary>
    public sealed class InMemoryAssistantRepository : IAssistantRepository
    {
        private const int StepDelayMs = 600;
        private const int ReplyDelayMs = 1200;
        private const int HeartbeatMs = 30000;

        private readonly List<ChatMessage> _messages = new List<ChatMessage>();
        private readonly Dictionary<string, ConversationInfo> _conversations = new Dictionary<string, ConversationInfo>();
        private LiveStep _live;
        private int _next;

        private event Action Changed;

        public IDisposable WatchConversations(string uid, Action<IReadOnlyList<ConversationInfo>> onChanged, Action<Exception> onError) =>
            Subscribe(() => onChanged(_conversations.Values.OrderByDescending(c => c.UpdatedAt ?? DateTime.MaxValue).ToList()));

        public IDisposable WatchMessages(string uid, Action<IReadOnlyList<ChatMessage>, bool> onChanged, Action<Exception> onError) =>
            Subscribe(() => onChanged(_messages.ToList(), false));

        public IDisposable WatchLive(string uid, Action<LiveStep> onChanged, Action<Exception> onError) =>
            Subscribe(() => onChanged(_live));

        public IDisposable WatchStatus(Action<AssistantStatus> onChanged, Action<Exception> onError)
        {
            // A heartbeat like the PC's, so the demo assistant never looks switched off.
            var stop = new Unsubscribe(null);
            Beat(onChanged, stop);
            return stop;
        }

        private static async void Beat(Action<AssistantStatus> onChanged, Unsubscribe stop)
        {
            while (!stop.Stopped)
            {
                onChanged(new AssistantStatus(AssistantState.Ready, DateTime.UtcNow));
                await Task.Delay(HeartbeatMs);
            }
        }

        public Task<string> GetAssistantNameAsync(string uid) => Task.FromResult(string.Empty);

        public string NewConversationId(string uid) => $"demo-chat-{++_next}";

        public Task StartConversationAsync(string uid, string conversationId, string question)
        {
            var text = AssistantChat.NormalizeQuestion(question);
            var now = DateTime.UtcNow;
            _conversations[conversationId] = new ConversationInfo(conversationId, AssistantChat.MakeTitle(text), now, now);
            return Add(conversationId, text);
        }

        public Task AskAsync(string uid, string conversationId, string question)
        {
            var text = AssistantChat.NormalizeQuestion(question);
            var cid = string.IsNullOrEmpty(conversationId) ? ChatMessage.LegacyConversationId : conversationId;
            if (_conversations.TryGetValue(cid, out var chat))
                _conversations[cid] = new ConversationInfo(cid, chat.Title, chat.CreatedAt, DateTime.UtcNow);
            return Add(cid, text);
        }

        public Task DeleteConversationAsync(string uid, string conversationId)
        {
            _messages.RemoveAll(m => m.ConversationId == conversationId);
            _conversations.Remove(conversationId);
            Changed?.Invoke();
            return Task.CompletedTask;
        }

        private async Task Add(string conversationId, string text)
        {
            var id = $"demo-q-{++_next}";
            _messages.Add(new ChatMessage(id, ChatRole.User, text, null, DateTime.UtcNow, conversationId, false));
            Changed?.Invoke();
            Answer(id, conversationId, text);
            await Task.Yield();
        }

        private async void Answer(string questionId, string conversationId, string question)
        {
            await Task.Delay(StepDelayMs);
            _live = new LiveStep(questionId, "Looking up the Portable Power Drill", DateTime.UtcNow);
            Changed?.Invoke();
            await Task.Delay(ReplyDelayMs);
            // The question may have been deleted meanwhile: the real assistant answers nothing then.
            if (_messages.All(m => m.Id != questionId)) return;
            _messages.Add(new ChatMessage(ChatMessage.ReplyIdPrefix + questionId, ChatRole.Assistant, Reply(question), questionId,
                DateTime.UtcNow, conversationId, false));
            _live = null;
            Changed?.Invoke();
        }

        private static string Reply(string question) =>
            "This is the **demo** assistant, so this answer is made up.\n\n" +
            "## Portable Power Drill\n" +
            "It is kept on *Shelf A, row 1*, in the middle of the room.\n\n" +
            "- Last check: **Looks good**\n" +
            "- With: nobody, it's on the shelf\n" +
            "  - Battery: charged\n\n" +
            "1. Walk to Shelf A\n" +
            "2. Look on the first row\n\n" +
            $"You asked: `{question}`";

        private IDisposable Subscribe(Action send)
        {
            Changed += send;
            send();
            return new Unsubscribe(() => Changed -= send);
        }

        private sealed class Unsubscribe : IDisposable
        {
            private Action _stop;
            public Unsubscribe(Action stop) => _stop = stop;

            public bool Stopped { get; private set; }

            public void Dispose()
            {
                Stopped = true;
                _stop?.Invoke();
                _stop = null;
            }
        }
    }
}
