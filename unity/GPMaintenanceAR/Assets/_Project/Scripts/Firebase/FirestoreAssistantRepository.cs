using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Firebase.Extensions;
using Firebase.Firestore;
using GP.Core.Assistant;
using GP.Core.Services;

namespace GP.Firebase
{
    /// <summary>
    /// The person's chats with the assistant against Firestore (aiChats/{uid}: conversations,
    /// messages, live/now; aiStatus/assistant; aiProfiles/{uid}), the same documents the dashboard's
    /// Assistant page uses. The phone writes only questions and its own chats; the assistant's account
    /// on the PC writes the replies and the live step. firestore.rules lets each write only its part.
    /// Persistence is on (FirebaseBootstrap), so a question written offline shows at once and is sent
    /// when signal returns; the screens never wait for the server before showing it.
    /// </summary>
    public sealed class FirestoreAssistantRepository : IAssistantRepository
    {
        /// <summary>The latest messages of all chats in one listener, not the whole history (as the dashboard).</summary>
        private const int MessageWindow = 500;

        /// <summary>The most recently used chats the list shows.</summary>
        private const int ConversationWindow = 100;

        /// <summary>Firestore takes at most 500 writes in one batch.</summary>
        private const int BatchSize = 500;

        private readonly FirebaseFirestore _db = FirebaseFirestore.DefaultInstance;

        private CollectionReference Messages(string uid) =>
            _db.Collection(FirestorePaths.AiChats).Document(uid).Collection(FirestorePaths.AiMessages);

        private CollectionReference Conversations(string uid) =>
            _db.Collection(FirestorePaths.AiChats).Document(uid).Collection(FirestorePaths.AiConversations);

        public IDisposable WatchConversations(string uid, Action<IReadOnlyList<ConversationInfo>> onChanged, Action<Exception> onError)
        {
            var query = Conversations(Require(uid)).OrderByDescending("updatedAt").Limit(ConversationWindow);
            return Listen<QuerySnapshot>(query.Listen, snapshot =>
                onChanged(snapshot.Documents.Select(FirestoreMapping.ToConversation).Where(c => c != null).ToList()),
                onError);
        }

        public IDisposable WatchMessages(string uid, Action<IReadOnlyList<ChatMessage>, bool> onChanged, Action<Exception> onError)
        {
            var query = Messages(Require(uid)).OrderBy("createdAt").LimitToLast(MessageWindow);
            // Metadata changes too: a question reaching the server changes nothing in it but its
            // pending flag, and going offline only where the list comes from. Without them a question
            // sent offline would say "Waiting for connection" until something else changed.
            return Listen<QuerySnapshot>(callback => query.Listen(MetadataChanges.Include, callback), snapshot =>
                onChanged(snapshot.Documents.Select(FirestoreMapping.ToChatMessage).Where(m => m != null).ToList(), snapshot.Metadata.IsFromCache),
                onError);
        }

        public IDisposable WatchLive(string uid, Action<LiveStep> onChanged, Action<Exception> onError)
        {
            var doc = _db.Collection(FirestorePaths.AiChats).Document(Require(uid)).Collection(FirestorePaths.AiLive).Document(FirestorePaths.AiLiveNow);
            return Listen<DocumentSnapshot>(doc.Listen, snapshot => onChanged(FirestoreMapping.ToLiveStep(snapshot)), onError);
        }

        public IDisposable WatchStatus(Action<AssistantStatus> onChanged, Action<Exception> onError)
        {
            var doc = _db.Collection(FirestorePaths.AiStatus).Document(FirestorePaths.AiStatusAssistant);
            return Listen<DocumentSnapshot>(doc.Listen, snapshot => onChanged(FirestoreMapping.ToAssistantStatus(snapshot)), onError);
        }

        public Task<string> GetAssistantNameAsync(string uid)
        {
            var doc = _db.Collection(FirestorePaths.AiProfiles).Document(Require(uid));
            return Guard(async () =>
            {
                var snapshot = await doc.GetSnapshotAsync();
                return snapshot.Exists && snapshot.TryGetValue<string>("assistantName", out var name) ? name ?? string.Empty : string.Empty;
            });
        }

        public string NewConversationId(string uid) => Conversations(Require(uid)).Document().Id;

        public Task StartConversationAsync(string uid, string conversationId, string question)
        {
            var text = AssistantChat.NormalizeQuestion(question);
            if (string.IsNullOrEmpty(conversationId) || conversationId == ChatMessage.LegacyConversationId)
                throw new InvalidOperationException("That chat can't be started again. Start a new one.");

            // One write for the chat and its first question: the rules see both, and a chat never
            // exists without its question (or the other way round).
            var batch = _db.StartBatch();
            batch.Set(Conversations(Require(uid)).Document(conversationId), new Dictionary<string, object>
            {
                ["title"] = AssistantChat.MakeTitle(text),
                ["createdAt"] = FieldValue.ServerTimestamp,
                ["updatedAt"] = FieldValue.ServerTimestamp,
            });
            batch.Set(Messages(uid).Document(), Question(text, conversationId));
            return Guard(() => batch.CommitAsync());
        }

        public Task AskAsync(string uid, string conversationId, string question)
        {
            var text = AssistantChat.NormalizeQuestion(question);
            var cid = string.IsNullOrEmpty(conversationId) ? ChatMessage.LegacyConversationId : conversationId;
            var saved = Guard(() => Messages(Require(uid)).Document().SetAsync(Question(text, cid)));
            // Moves the chat up the list. The earlier chat has no document to move. Written after the
            // question, so offline both go in that order when signal returns.
            if (cid != ChatMessage.LegacyConversationId) _ = Touch(Conversations(uid).Document(cid));
            return saved;
        }

        public Task DeleteConversationAsync(string uid, string conversationId)
        {
            Require(uid);
            if (string.IsNullOrEmpty(conversationId)) return Task.CompletedTask;
            var legacy = conversationId == ChatMessage.LegacyConversationId;
            return Guard(async () =>
            {
                // The earlier chat's messages have no conversationId, which a query can't ask for, so
                // all are read and those of other chats left out.
                Query query = legacy ? (Query)Messages(uid) : Messages(uid).WhereEqualTo("conversationId", conversationId);
                var snapshot = await query.GetSnapshotAsync();
                var refs = snapshot.Documents
                    .Where(doc => !legacy || FirestoreMapping.IsLegacyMessage(doc))
                    .Select(doc => doc.Reference)
                    .ToList();
                // Messages first: if this stops halfway, the chat is still listed and can be deleted again.
                for (var i = 0; i < refs.Count; i += BatchSize)
                {
                    var batch = _db.StartBatch();
                    foreach (var reference in refs.Skip(i).Take(BatchSize)) batch.Delete(reference);
                    await batch.CommitAsync();
                }
                if (!legacy) await Conversations(uid).Document(conversationId).DeleteAsync();
            });
        }

        private static Dictionary<string, object> Question(string text, string conversationId) => new Dictionary<string, object>
        {
            ["role"] = "user",
            ["text"] = text,
            ["createdAt"] = FieldValue.ServerTimestamp,
            ["conversationId"] = conversationId,
        };

        // Best effort: the question is saved either way, so a failure here (the chat was deleted on
        // another device) only leaves the chat where it was in the list.
        private static async Task Touch(DocumentReference conversation)
        {
            try
            {
                await conversation.UpdateAsync(new Dictionary<string, object> { ["updatedAt"] = FieldValue.ServerTimestamp });
            }
            catch (Exception)
            {
                // Nothing to tell the person: their question went through.
            }
        }

        private static string Require(string uid)
        {
            if (string.IsNullOrEmpty(uid)) throw new RepositoryException(RepositoryFailure.NotAllowed);
            return uid;
        }

        // Same shape as the other listeners: a fault in the listener task is the only sign the server
        // stopped it (the rules refused the read once the account was switched off), so it is passed on.
        private static IDisposable Listen<T>(Func<Action<T>, ListenerRegistration> listen, Action<T> onSnapshot, Action<Exception> onError)
        {
            ListenerHandle handle = null;
            var registration = listen(snapshot =>
            {
                if (handle != null && handle.Stopped) return;
                try
                {
                    onSnapshot(snapshot);
                }
                catch (Exception e)
                {
                    onError?.Invoke(e);
                }
            });
            handle = new ListenerHandle(registration);
            registration.ListenerTask.ContinueWithOnMainThread(task =>
            {
                if (task.IsFaulted && !handle.Stopped) onError?.Invoke(Translate(task.Exception));
            });
            return handle;
        }

        // Firestore's errors in words the screens understand (see FailureText).
        private static async Task<T> Guard<T>(Func<Task<T>> work)
        {
            try
            {
                return await work();
            }
            catch (Exception e) when (FindFirestore(e) != null)
            {
                throw Translate(e);
            }
        }

        private static async Task Guard(Func<Task> work)
        {
            try
            {
                await work();
            }
            catch (Exception e) when (FindFirestore(e) != null)
            {
                throw Translate(e);
            }
        }

        private static Exception Translate(Exception e)
        {
            var firestore = FindFirestore(e);
            if (firestore == null) return e;
            var reason = firestore.ErrorCode switch
            {
                FirestoreError.Unavailable => RepositoryFailure.Network,
                FirestoreError.DeadlineExceeded => RepositoryFailure.Network,
                FirestoreError.PermissionDenied => RepositoryFailure.NotAllowed,
                FirestoreError.Unauthenticated => RepositoryFailure.NotAllowed,
                FirestoreError.Aborted => RepositoryFailure.Conflict,
                FirestoreError.NotFound => RepositoryFailure.NotFound,
                _ => RepositoryFailure.Unknown,
            };
            return new RepositoryException(reason, firestore);
        }

        private static FirestoreException FindFirestore(Exception e)
        {
            while (e is AggregateException aggregate && aggregate.InnerExceptions.Count == 1) e = aggregate.InnerExceptions[0];
            return e as FirestoreException;
        }

        private sealed class ListenerHandle : IDisposable
        {
            private ListenerRegistration _registration;
            public ListenerHandle(ListenerRegistration registration) => _registration = registration;

            /// <summary>True once the screen let go; nothing may reach it after that.</summary>
            public bool Stopped { get; private set; }

            public void Dispose()
            {
                Stopped = true;
                _registration?.Stop();
                _registration = null;
            }
        }
    }
}
