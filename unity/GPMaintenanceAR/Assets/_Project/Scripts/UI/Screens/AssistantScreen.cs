using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Assistant;
using GP.Core.Domain;
using GP.Core.Services;
using GP.UI.Components;
using UnityEngine;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// The assistant tab: a private chat with the assistant on the workshop PC, the same chats as the
    /// dashboard's Assistant page. One chat is open at a time: the assistant's replies as plain text
    /// with its name above, the person's questions in a soft bubble on the right, and under a question
    /// with no reply yet a quiet line saying what the assistant is doing. "Chats" (top left) opens the
    /// list of chats (New chat at the top, Delete on each); the round "+" (top right) starts a new one.
    /// A new chat has no name in the top row yet; the greeting below says enough. A new chat shows a greeting and three questions to
    /// start with. Questions show the moment they are sent, offline too, and go when signal returns.
    /// What the screen says and when comes from <see cref="AssistantChat"/>; replies are drawn by
    /// <see cref="ChatMarkdown"/>, which escapes them so no reply can add rich-text tags of its own.
    /// </summary>
    public sealed class AssistantScreen : ScreenController
    {
        // Within this many px of the end counts as "at the newest message", so a new one scrolls into view.
        private const float BottomSlack = 60f;

        // Often enough for the heartbeat (90 s) and the ten-minute "No reply"; redraws only on a change.
        private const long TickMs = 5000;

        private readonly ScreenServices _services;
        private Label _title, _hello, _notice, _error, _listEmpty, _listError, _confirmTitle;
        private VisualElement _screen, _chatView, _listView, _empty, _suggestions, _thread, _list, _confirm, _tabBar;
        private ScrollView _messages, _listScroll;
        private TextField _question;
        private Button _send;
        private SendArrow _arrow;
        private KeyboardLift _keyboard;
        private IVisualElementScheduledItem _tick;
        private IDisposable _watchConversations, _watchMessages, _watchLive, _watchStatus;

        private string _uid;
        private IReadOnlyList<ConversationInfo> _docs = Array.Empty<ConversationInfo>();
        private IReadOnlyList<ChatMessage> _all = Array.Empty<ChatMessage>();
        private IReadOnlyList<Conversation> _chats = Array.Empty<Conversation>();
        private LiveStep _live;
        private AssistantStatus _status;
        private bool _statusKnown, _offline, _docsLoaded, _messagesLoaded;
        private string _assistantName = AssistantChat.DefaultAssistantName;
        private UserRole? _suggestionsFor;

        // The open chat; null is a new chat that has no question yet.
        private string _currentId;

        // Chats being deleted: hidden at once, before the server has done it.
        private readonly HashSet<string> _deleting = new HashSet<string>();
        private string _confirmId;

        // A question on its way. Cleared as soon as it shows in the chat (which is at once, offline
        // too), not when the server confirms it, so the box is free again straight away.
        private bool _sending;
        private string _sendingCid, _sendingText;
        private int _sendRun;

        // Message elements by id, so a new message doesn't rebuild every reply (messages never change).
        private readonly Dictionary<string, VisualElement> _built = new Dictionary<string, VisualElement>();
        private string _shownKey;
        private bool _stickToBottom = true;

        // Set by the person's own moves (send, open a chat): go to the end whatever they were looking at.
        private bool _toBottom = true;
        private bool _keyboardUp;
        private bool _errorIsLoad;

        // Bumped every time the screen opens or closes, so a late answer for an earlier visit is dropped.
        private int _token;

        public AssistantScreen(ScreenServices services) => _services = services;

        protected override void Bind()
        {
            _screen = Q<VisualElement>("assistant");
            _chatView = Q<VisualElement>("chat-view");
            _listView = Q<VisualElement>("list-view");
            _title = Q<Label>("title");
            _hello = Q<Label>("hello");
            _notice = Q<Label>("notice");
            _error = Q<Label>("error");
            _empty = Q<VisualElement>("empty");
            _suggestions = Q<VisualElement>("suggestions");
            _thread = Q<VisualElement>("thread");
            _messages = Q<ScrollView>("messages");
            _question = Q<TextField>("question");
            _send = Q<Button>("send");
            _list = Q<VisualElement>("list");
            _listScroll = Q<ScrollView>("list-scroll");
            _listEmpty = Q<Label>("list-empty");
            _listError = Q<Label>("list-error");
            _confirm = Q<VisualElement>("confirm");
            _confirmTitle = Q<Label>("confirm-title");
            _tabBar = Q<VisualElement>("tabbar");

            _arrow = new SendArrow();
            _send.Add(_arrow);
            _send.clicked += () => Send(_question.value, _currentId, true);
            _question.RegisterValueChangedCallback(_ => UpdateSend());

            Q<Button>("open-list").clicked += () => ShowList(true);
            Q<Button>("new-chat").clicked += NewChat;
            var closeList = Q<Button>("close-list");
            BackChevron.AddTo(closeList);
            closeList.clicked += () => ShowList(false);
            Q<Button>("list-new").clicked += () =>
            {
                NewChat();
                ShowList(false);
            };
            Q<Button>("confirm-cancel").clicked += HideConfirm;
            Q<Button>("confirm-delete").clicked += DeleteConfirmed;
            TabBar.Bind(Root, Router, ScreenId.Assistant);

            // Follow the newest message only while the person is already at the end: someone
            // reading further up isn't pulled down by a reply.
            _messages.verticalScroller.valueChanged += value =>
                _stickToBottom = value >= _messages.verticalScroller.highValue - BottomSlack;
            _messages.contentContainer.RegisterCallback<GeometryChangedEvent>(_ => KeepAtBottom());
            _messages.contentViewport.RegisterCallback<GeometryChangedEvent>(_ => KeepAtBottom());

            // While the keyboard is up the tab bar would sit under it; the box goes just above it.
            _keyboard = new KeyboardLift(_screen, up =>
            {
                _keyboardUp = up;
                ShowTabBar();
            });

            _tick = Root.schedule.Execute(Render).Every(TickMs);
            _tick.Pause();
        }

        public override void OnShow(object argument)
        {
            var token = ++_token;
            var user = _services.CurrentUser;
            if (user?.Uid != _uid) Forget();
            _uid = user?.Uid;

            _hello.text = AssistantChat.Greeting(user?.DisplayName);
            ShowSuggestions(user?.Role ?? UserRole.Employee);
            ShowList(false);
            ShowError(null);
            _toBottom = true;
            _shownKey = null;
            UpdateSend();
            if (string.IsNullOrEmpty(_uid))
            {
                ShowError(FailureText.NotAllowed);
                return;
            }

            var chat = _services.Assistant;
            var uid = _uid;
            _watchMessages = chat.WatchMessages(uid, (messages, fromCache) =>
            {
                _all = messages;
                _offline = fromCache;
                _messagesLoaded = true;
                // The list came back: a "couldn't load" line is out of date (a send failure isn't).
                if (_errorIsLoad) ShowError(null);
                Regroup();
            }, OnLoadError);
            _watchConversations = chat.WatchConversations(uid, docs =>
            {
                _docs = docs;
                _docsLoaded = true;
                Regroup();
            }, OnLoadError);
            // The step and the heartbeat are extras: without them the chat still works, so their
            // failures say nothing (no "offline" notice from a heartbeat that couldn't be read).
            _watchLive = chat.WatchLive(uid, live =>
            {
                _live = live;
                Render();
            }, _ => { });
            _watchStatus = chat.WatchStatus(status =>
            {
                _status = status;
                _statusKnown = true;
                Render();
            }, _ =>
            {
                _statusKnown = false;
                Render();
            });
            LoadAssistantName(token, uid);
            _tick.Resume();
            _keyboard.Start();
            Render();
        }

        public override void OnHide()
        {
            _token++;
            _tick.Pause();
            _keyboard.Stop();
            _keyboardUp = false;
            ShowTabBar();
            _question.Blur();
            HideConfirm();
            _watchMessages?.Dispose();
            _watchConversations?.Dispose();
            _watchLive?.Dispose();
            _watchStatus?.Dispose();
            _watchMessages = _watchConversations = _watchLive = _watchStatus = null;
            _statusKnown = false;
        }

        public override bool OnBack()
        {
            if (!_confirm.ClassListContains("gp-hidden"))
            {
                HideConfirm();
                return true;
            }
            if (!_listView.ClassListContains("gp-hidden"))
            {
                ShowList(false);
                return true;
            }
            return false;
        }

        // Someone else signed in: nothing of the last person's chats may stay on screen.
        private void Forget()
        {
            _docs = Array.Empty<ConversationInfo>();
            _all = Array.Empty<ChatMessage>();
            _chats = Array.Empty<Conversation>();
            _live = null;
            _status = null;
            _docsLoaded = _messagesLoaded = _offline = false;
            _currentId = null;
            _deleting.Clear();
            _built.Clear();
            _thread.Clear();
            _sending = false;
            _sendRun++;
            _question.value = string.Empty;
            _assistantName = AssistantChat.DefaultAssistantName;
            _suggestionsFor = null;
        }

        private void OnLoadError(Exception e)
        {
            ShowError(FailureText.ForLoad(e, "Couldn't load your chats. Check your connection."), true);
        }

        private async void LoadAssistantName(int token, string uid)
        {
            try
            {
                var name = AssistantChat.AssistantName(await _services.Assistant.GetAssistantNameAsync(uid));
                if (token != _token || name == _assistantName) return;
                _assistantName = name;
                // The name is on every reply.
                _built.Clear();
                _shownKey = null;
                Render();
            }
            catch (Exception)
            {
                // "Shelfinder" will do.
            }
        }

        // ---------- data in ----------

        private void Regroup()
        {
            _chats = AssistantChat.Group(_docs, _all).Where(c => !_deleting.Contains(c.Id)).ToList();
            if (_sending && AssistantChat.HasQuestion(_all, _sendingCid, _sendingText))
            {
                _sending = false;
                UpdateSend();
            }
            // The open chat was deleted (here or on the dashboard): back to a new one. Not before both
            // lists have arrived, and not while its first question is on its way.
            if (_currentId != null && _docsLoaded && _messagesLoaded && AssistantChat.Find(_chats, _currentId) == null
                && !(_sending && _sendingCid == _currentId))
            {
                _currentId = null;
            }
            Render();
            if (!_listView.ClassListContains("gp-hidden")) ShowChats();
        }

        // ---------- the open chat ----------

        private void Render()
        {
            if (string.IsNullOrEmpty(_uid)) return;
            var now = DateTime.UtcNow;
            var chat = AssistantChat.Find(_chats, _currentId);
            var messages = chat?.Messages ?? (IReadOnlyList<ChatMessage>)Array.Empty<ChatMessage>();
            var waiting = chat?.Waiting ?? (IReadOnlyList<ChatMessage>)Array.Empty<ChatMessage>();

            _title.text = chat?.Title
                ?? (_sending && _sendingCid == _currentId && _currentId != null ? AssistantChat.MakeTitle(_sendingText) : string.Empty);
            SetVisible(_empty, messages.Count == 0 && !_sending);

            var key = string.Join(",", messages.Select(m => m.Id)) + "#" + AssistantChat.WaitKey(waiting, _live, now, _offline);
            if (key != _shownKey)
            {
                // Decided before the redraw, from where the person was looking.
                _stickToBottom = _toBottom || IsAtBottom();
                _toBottom = false;
                _shownKey = key;
                var unanswered = new HashSet<string>(waiting.Select(q => q.Id));
                _thread.Clear();
                foreach (var message in messages)
                {
                    _thread.Add(Element(message));
                    if (message.IsQuestion && unanswered.Contains(message.Id)) _thread.Add(WaitLine(message, now));
                }
                KeepAtBottom();
            }

            // No connection is said under the question it holds back; the assistant's state only
            // when the phone can know it.
            string notice = null;
            if (!AssistantChat.WaitingForSignal(messages, _offline) && _statusKnown && !_offline)
                notice = AssistantChat.Notice(AssistantChat.Availability(_status, now));
            _notice.text = notice ?? string.Empty;
            SetVisible(_notice, notice != null);
        }

        private VisualElement Element(ChatMessage message)
        {
            if (_built.TryGetValue(message.Id, out var built)) return built;
            var box = new VisualElement();
            box.AddToClassList("gp-msg");
            if (message.IsQuestion)
            {
                box.AddToClassList("gp-msg--user");
                // What the person typed is shown exactly as typed: no rich text at all.
                box.Add(Text(message.Text, false, "gp-msg-text"));
            }
            else
            {
                box.AddToClassList("gp-msg--assistant");
                box.Add(Text(_assistantName, false, "gp-msg-name"));
                foreach (var block in ChatMarkdown.Parse(message.Text)) box.Add(Block(block));
            }
            _built[message.Id] = box;
            return box;
        }

        private static VisualElement Block(ChatBlock block)
        {
            switch (block.Kind)
            {
                case ChatBlockKind.ListItem:
                    var row = new VisualElement();
                    row.AddToClassList("gp-msg-item");
                    if (block.Depth > 0) row.AddToClassList("gp-msg-item--nested");
                    row.Add(Text(block.Marker, false, "gp-msg-marker"));
                    row.Add(Text(block.RichText, true, "gp-msg-text"));
                    return row;
                case ChatBlockKind.Code:
                    return Text(block.PlainText, false, "gp-msg-code");
                default:
                    var label = Text(block.RichText, true, "gp-msg-text");
                    label.AddToClassList("gp-msg-block");
                    return label;
            }
        }

        private static Label Text(string text, bool rich, string className)
        {
            var label = new Label(text) { enableRichText = rich };
            label.AddToClassList(className);
            return label;
        }

        private VisualElement WaitLine(ChatMessage question, DateTime now)
        {
            var wait = AssistantChat.Wait(question, _live, now, _offline);
            var line = new VisualElement();
            line.AddToClassList("gp-msg-wait");
            line.Add(Text(wait.Text, false, "gp-msg-wait-text"));
            if (wait.Kind == WaitKind.Expired)
            {
                var again = new Button(() => Send(question.Text, question.ConversationId, false)) { text = AssistantChat.TryAgain, focusable = false };
                again.AddToClassList("gp-button");
                again.AddToClassList("gp-msg-retry");
                line.Add(again);
            }
            return line;
        }

        private void ShowSuggestions(UserRole role)
        {
            if (_suggestionsFor == role) return;
            _suggestionsFor = role;
            _suggestions.Clear();
            foreach (var text in AssistantChat.Suggestions(role))
            {
                var chip = new Button(() => Send(text, _currentId, false)) { text = text, focusable = false };
                chip.AddToClassList("gp-suggestion");
                _suggestions.Add(chip);
            }
        }

        private void NewChat()
        {
            _currentId = null;
            _toBottom = true;
            _shownKey = null;
            ShowError(null);
            Render();
        }

        private void UpdateSend()
        {
            var can = !_sending && AssistantChat.CanSend(_question.value);
            _send.SetEnabled(can);
            _arrow.Active = can;
        }

        private async void Send(string raw, string conversationId, bool fromBox)
        {
            if (_sending || string.IsNullOrEmpty(_uid)) return;
            string text;
            try
            {
                text = AssistantChat.NormalizeQuestion(raw);
            }
            catch (ArgumentException e)
            {
                ShowError(e.Message);
                return;
            }

            var token = _token;
            var run = ++_sendRun;
            var uid = _uid;
            var repository = _services.Assistant;
            var isNew = string.IsNullOrEmpty(conversationId);
            ShowError(null);
            try
            {
                var cid = isNew ? repository.NewConversationId(uid) : conversationId;
                _sending = true;
                _sendingCid = cid;
                _sendingText = text;
                _currentId = cid;
                _toBottom = true;
                // Cleared at once, like any chat app; put back below if the question doesn't go.
                if (fromBox) _question.value = string.Empty;
                UpdateSend();
                Render();

                if (isNew) await repository.StartConversationAsync(uid, cid, text);
                else await repository.AskAsync(uid, cid, text);
            }
            catch (Exception e)
            {
                if (token != _token || uid != _uid) return;
                ShowError(FailureText.ForAction(e));
                if (fromBox && string.IsNullOrEmpty(_question.value)) _question.value = text;
            }
            finally
            {
                if (run == _sendRun && _sending)
                {
                    _sending = false;
                    UpdateSend();
                    Render();
                }
            }
        }

        private void ShowError(string message, bool load = false)
        {
            _errorIsLoad = load && !string.IsNullOrEmpty(message);
            _error.text = message ?? string.Empty;
            SetVisible(_error, !string.IsNullOrEmpty(message));
        }

        // ---------- following the newest message ----------

        private bool IsAtBottom()
        {
            var end = _messages.contentContainer.layout.height - _messages.contentViewport.layout.height;
            return float.IsNaN(end) || end <= 0f || _messages.scrollOffset.y >= end - BottomSlack;
        }

        // After the layout has caught up with the new content, so the end is where it now is.
        private void KeepAtBottom()
        {
            if (!_stickToBottom) return;
            _messages.schedule.Execute(() =>
            {
                if (!_stickToBottom) return;
                var scroller = _messages.verticalScroller;
                scroller.value = scroller.highValue;
            });
        }

        // ---------- the list of chats ----------

        private void ShowList(bool show)
        {
            HideConfirm();
            SetVisible(_listView, show);
            SetVisible(_chatView, !show);
            ShowTabBar();
            _listError.text = string.Empty;
            SetVisible(_listError, false);
            if (show)
            {
                _question.Blur();
                ShowChats();
                _listScroll.scrollOffset = Vector2.zero;
            }
            else
            {
                _shownKey = null;
                Render();
            }
        }

        private void ShowChats()
        {
            _list.Clear();
            var now = DateTime.UtcNow;
            var zone = TimeZoneInfo.Local;
            foreach (var chat in _chats)
            {
                var row = new VisualElement();
                row.AddToClassList("gp-chat-row");
                row.EnableInClassList("gp-chat-row--open", chat.Id == _currentId);

                var open = new Button(() => OpenChat(chat.Id)) { focusable = false };
                open.AddToClassList("gp-chat-row-open");
                open.Add(Text(chat.Title, false, "gp-chat-row-title"));
                open.Add(Text(AssistantChat.DayLabel(chat.LastAt, now, zone), false, "gp-chat-row-day"));
                row.Add(open);

                var delete = new Button(() => AskToDelete(chat)) { text = "Delete", focusable = false };
                delete.AddToClassList("gp-chat-row-delete");
                row.Add(delete);
                _list.Add(row);
            }
            SetVisible(_listEmpty, _chats.Count == 0);
        }

        // The list has the whole screen (Back closes it), and the keyboard would cover the tab bar.
        private void ShowTabBar() => SetVisible(_tabBar, !_keyboardUp && _listView.ClassListContains("gp-hidden"));

        private void OpenChat(string id)
        {
            _currentId = id;
            _toBottom = true;
            ShowError(null);
            ShowList(false);
        }

        private void AskToDelete(Conversation chat)
        {
            _confirmId = chat.Id;
            _confirmTitle.text = chat.Title;
            SetVisible(_confirm, true);
        }

        private void HideConfirm()
        {
            _confirmId = null;
            SetVisible(_confirm, false);
        }

        private async void DeleteConfirmed()
        {
            var id = _confirmId;
            HideConfirm();
            if (id == null || string.IsNullOrEmpty(_uid)) return;
            var uid = _uid;
            var token = _token;
            // Gone from the list at once; the server catches up (offline: when signal returns).
            _deleting.Add(id);
            if (_currentId == id) _currentId = null;
            Regroup();
            try
            {
                await _services.Assistant.DeleteConversationAsync(uid, id);
                if (uid == _uid) _deleting.Remove(id);
            }
            catch (Exception e)
            {
                if (uid != _uid) return;
                _deleting.Remove(id);
                Regroup();
                if (token != _token) return;
                _listError.text = FailureText.ForAction(e);
                SetVisible(_listError, true);
            }
        }
    }
}
