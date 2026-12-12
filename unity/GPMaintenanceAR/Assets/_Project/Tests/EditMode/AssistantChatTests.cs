using System;
using System.Linq;
using GP.Core.Assistant;
using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class AssistantChatTests
    {
        private static readonly DateTime T0 = new DateTime(2026, 12, 12, 10, 0, 0, DateTimeKind.Utc);

        private static ChatMessage Q(string id, string cid, int minute, string text = "Where is the drill?", bool pending = false) =>
            new ChatMessage(id, ChatRole.User, text, null, minute < 0 ? (DateTime?)null : T0.AddMinutes(minute), cid, pending);

        private static ChatMessage A(string questionId, string cid, int minute, string text = "On shelf A.") =>
            new ChatMessage(ChatMessage.ReplyIdPrefix + questionId, ChatRole.Assistant, text, questionId, T0.AddMinutes(minute), cid, false);

        // ---------- mapping ----------

        [Test]
        public void MessagesNeedAKnownRoleAndSomeText()
        {
            Assert.IsNull(ChatMessage.FromFields("m1", "system", "hi", null, T0, "c1", false));
            Assert.IsNull(ChatMessage.FromFields("m1", "user", "   ", null, T0, "c1", false));
            Assert.IsNull(ChatMessage.FromFields("m1", "user", null, null, T0, "c1", false));
            var q = ChatMessage.FromFields("m1", "user", "hi", "ignored", T0, "c1", true);
            Assert.AreEqual(ChatRole.User, q.Role);
            Assert.IsNull(q.ReplyTo, "only replies answer something");
            Assert.IsTrue(q.IsPending);
            var a = ChatMessage.FromFields("reply-m1", "assistant", "hello", "m1", T0, "c1", false);
            Assert.AreEqual("m1", a.ReplyTo);
        }

        [Test]
        public void AMessageWithoutAChatBelongsToTheEarlierChat()
        {
            Assert.AreEqual("main", ChatMessage.FromFields("m1", "user", "hi", null, T0, null, false).ConversationId);
            Assert.AreEqual("main", ChatMessage.FromFields("m1", "user", "hi", null, T0, "", false).ConversationId);
            Assert.AreEqual("c1", ChatMessage.FromFields("m1", "user", "hi", null, T0, "c1", false).ConversationId);
        }

        [Test]
        public void ConversationsNeedATitleAndKeepItWithinTheLimit()
        {
            Assert.IsNull(ConversationInfo.FromFields("c1", " ", T0, T0));
            Assert.AreEqual("Drill", ConversationInfo.FromFields("c1", "  Drill ", T0, T0).Title);
            Assert.AreEqual(80, ConversationInfo.FromFields("c1", new string('x', 120), T0, T0).Title.Length);
        }

        [Test]
        public void LiveStepsAndStatusesNeedTheirFields()
        {
            Assert.IsNull(LiveStep.FromFields(null, "Looking", T0));
            Assert.IsNull(LiveStep.FromFields("q1", " ", T0));
            Assert.AreEqual("Looking up the drill", LiveStep.FromFields("q1", " Looking up the drill ", T0).Step);
            Assert.IsNull(AssistantStatus.FromFields("asleep", T0));
            Assert.AreEqual(AssistantState.Degraded, AssistantStatus.FromFields("degraded", T0).State);
        }

        // ---------- questions and titles ----------

        [Test]
        public void QuestionsAreTrimmedAndLimited()
        {
            Assert.AreEqual("Where?", AssistantChat.NormalizeQuestion("  Where?\n"));
            var empty = Assert.Throws<ArgumentException>(() => AssistantChat.NormalizeQuestion("   "));
            Assert.AreEqual(AssistantChat.EmptyQuestion, empty.Message);
            Assert.Throws<ArgumentException>(() => AssistantChat.NormalizeQuestion(new string('a', 2001)));
            Assert.AreEqual(2000, AssistantChat.NormalizeQuestion(" " + new string('a', 2000) + " ").Length);
            Assert.IsFalse(AssistantChat.CanSend(" \n "));
            Assert.IsFalse(AssistantChat.CanSend(null));
            Assert.IsTrue(AssistantChat.CanSend(" x "));
            Assert.IsFalse(AssistantChat.CanSend(new string('a', 2001)));
        }

        [Test]
        public void AShortQuestionIsItsOwnTitleOnOneLine()
        {
            Assert.AreEqual("Where is the drill?", AssistantChat.MakeTitle("  Where is\nthe   drill? "));
            Assert.AreEqual("New chat", AssistantChat.MakeTitle(" \n "));
            Assert.AreEqual("New chat", AssistantChat.MakeTitle(null));
        }

        [Test]
        public void ALongQuestionIsCutAtAWordBoundary()
        {
            var question = "Which of the tools on shelf A have not been checked since the start of the month, and who had them last?";
            var title = AssistantChat.MakeTitle(question);
            Assert.AreEqual("Which of the tools on shelf A have not been checked since…", title);
            Assert.LessOrEqual(title.Length, 61);
            Assert.LessOrEqual(title.Length, ConversationInfo.MaxTitleLength);
        }

        [Test]
        public void AVeryLongWordIsCutWhereItStands()
        {
            var title = AssistantChat.MakeTitle("Look " + new string('x', 100));
            Assert.AreEqual("Look " + new string('x', 55) + "…", title);
        }

        [Test]
        public void TrailingPunctuationIsDroppedBeforeTheEllipsis()
        {
            var title = AssistantChat.MakeTitle(new string('a', 40) + " bbbbbbbbbbbbbbbbbb, ccccccccccccccc");
            Assert.AreEqual(new string('a', 40) + " bbbbbbbbbbbbbbbbbb…", title);
        }

        [Test]
        public void ATitleNeverSplitsAnEmoji()
        {
            var title = AssistantChat.MakeTitle(new string('a', 59) + "\U0001F527\U0001F527 more");
            Assert.AreEqual(new string('a', 59) + "\U0001F527…", title);
        }

        // ---------- reading order ----------

        [Test]
        public void EachQuestionIsFollowedByItsReply()
        {
            var messages = new[] { A("q1", "c1", 1), Q("q2", "c1", 2), Q("q1", "c1", 0), A("q2", "c1", 3) };
            var thread = AssistantChat.Thread(messages).Select(m => m.Id).ToArray();
            CollectionAssert.AreEqual(new[] { "q1", "reply-q1", "q2", "reply-q2" }, thread);
        }

        [Test]
        public void AQuestionStillBeingSentGoesLastAndAnOrphanReplyIsLeftOut()
        {
            var messages = new[] { Q("q9", "c1", -1), Q("q1", "c1", 5), A("gone", "c1", 1) };
            CollectionAssert.AreEqual(new[] { "q1", "q9" }, AssistantChat.Thread(messages).Select(m => m.Id).ToArray());
        }

        [Test]
        public void UnansweredQuestionsAreTheOnesWithNoReply()
        {
            var messages = new[] { Q("q1", "c1", 0), A("q1", "c1", 1), Q("q2", "c1", 2) };
            CollectionAssert.AreEqual(new[] { "q2" }, AssistantChat.Unanswered(messages).Select(m => m.Id).ToArray());
        }

        // ---------- grouping ----------

        [Test]
        public void MessagesAreSortedIntoTheirChatsNewestFirst()
        {
            var docs = new[]
            {
                new ConversationInfo("c1", "Drill", T0, T0.AddMinutes(5)),
                new ConversationInfo("c2", "Wrench", T0, T0.AddMinutes(1)),
            };
            var messages = new[] { Q("q1", "c1", 0), A("q1", "c1", 1), Q("q2", "c2", 30) };
            var chats = AssistantChat.Group(docs, messages);
            CollectionAssert.AreEqual(new[] { "c2", "c1" }, chats.Select(c => c.Id).ToArray(), "the newest message moves a chat up");
            Assert.AreEqual(T0.AddMinutes(30), chats[0].LastAt);
            Assert.AreEqual(2, chats[1].Messages.Count);
            Assert.AreEqual(0, chats[1].Waiting.Count);
            Assert.AreEqual(1, chats[0].Waiting.Count);
        }

        [Test]
        public void TheOldSingleChatIsTheEarlierChat()
        {
            var messages = new[] { Q("q1", null, 0), A("q1", null, 1) };
            var chats = AssistantChat.Group(Array.Empty<ConversationInfo>(), messages);
            Assert.AreEqual(1, chats.Count);
            Assert.AreEqual("main", chats[0].Id);
            Assert.AreEqual("Earlier chat", chats[0].Title);
            Assert.IsTrue(chats[0].IsLegacy);
        }

        [Test]
        public void AChatWhoseDocumentHasNotArrivedIsNamedAfterItsFirstQuestionAndCountsAsNow()
        {
            var docs = new[] { new ConversationInfo("c1", "Older", T0, T0.AddDays(1)) };
            var messages = new[] { Q("q1", "c-new", -1, "Where is the ladder?", pending: true) };
            var chats = AssistantChat.Group(docs, messages);
            Assert.AreEqual("c-new", chats[0].Id);
            Assert.AreEqual("Where is the ladder?", chats[0].Title);
            Assert.IsNull(chats[0].LastAt);
            Assert.IsFalse(chats[0].IsLegacy);
        }

        [Test]
        public void RepliesLeftFromADeletedChatMakeNoChat()
        {
            var chats = AssistantChat.Group(Array.Empty<ConversationInfo>(), new[] { A("q1", "gone", 1) });
            Assert.AreEqual(0, chats.Count);
        }

        [Test]
        public void ASavedChatWithNoMessagesIsStillListed()
        {
            var chats = AssistantChat.Group(new[] { new ConversationInfo("c1", "Drill", T0, T0) }, null);
            Assert.AreEqual(1, chats.Count);
            Assert.AreEqual(T0, chats[0].LastAt);
            Assert.IsNotNull(AssistantChat.Find(chats, "c1"));
            Assert.IsNull(AssistantChat.Find(chats, "c2"));
            Assert.IsNull(AssistantChat.Find(chats, null));
        }

        [Test]
        public void DuplicateDocumentsAreListedOnce()
        {
            var doc = new ConversationInfo("c1", "Drill", T0, T0);
            Assert.AreEqual(1, AssistantChat.Group(new[] { doc, doc }, null).Count);
        }

        [Test]
        public void HasQuestionFindsTheTextInThatChatOnly()
        {
            var messages = new[] { Q("q1", "c1", -1, "Where?", pending: true) };
            Assert.IsTrue(AssistantChat.HasQuestion(messages, "c1", "Where?"));
            Assert.IsFalse(AssistantChat.HasQuestion(messages, "c2", "Where?"));
            Assert.IsFalse(AssistantChat.HasQuestion(messages, "c1", "Who?"));
        }

        // ---------- the assistant's state ----------

        [Test]
        public void AFreshHeartbeatSaysWhatTheAssistantIsDoing()
        {
            Assert.AreEqual(AssistantAvailability.Ready, AssistantChat.Availability(new AssistantStatus(AssistantState.Ready, T0), T0.AddSeconds(30)));
            Assert.AreEqual(AssistantAvailability.Busy, AssistantChat.Availability(new AssistantStatus(AssistantState.Busy, T0), T0.AddSeconds(90)));
            Assert.AreEqual(AssistantAvailability.Degraded, AssistantChat.Availability(new AssistantStatus(AssistantState.Degraded, T0), T0));
            Assert.AreEqual(AssistantAvailability.Ready, AssistantChat.Availability(new AssistantStatus(AssistantState.Ready, null), T0), "a heartbeat still being written");
        }

        [Test]
        public void AnOldOrMissingHeartbeatMeansNotRunning()
        {
            Assert.AreEqual(AssistantAvailability.Offline, AssistantChat.Availability(new AssistantStatus(AssistantState.Ready, T0), T0.AddSeconds(91)));
            Assert.AreEqual(AssistantAvailability.Offline, AssistantChat.Availability(new AssistantStatus(AssistantState.Stopping, T0), T0));
            Assert.AreEqual(AssistantAvailability.Offline, AssistantChat.Availability(null, T0));
        }

        [Test]
        public void OnlyAnAssistantThatCantAnswerGetsANotice()
        {
            Assert.AreEqual("The assistant is offline. It will answer when it's back.", AssistantChat.Notice(AssistantAvailability.Offline));
            Assert.IsNotNull(AssistantChat.Notice(AssistantAvailability.Degraded));
            Assert.IsNull(AssistantChat.Notice(AssistantAvailability.Ready));
            Assert.IsNull(AssistantChat.Notice(AssistantAvailability.Busy));
        }

        // ---------- waiting ----------

        [Test]
        public void TheLiveStepShowsUnderItsOwnQuestionWhileFresh()
        {
            var live = new LiveStep("q1", "Looking up the Portable Power Drill", T0);
            var wait = AssistantChat.Wait(Q("q1", "c1", 0), live, T0.AddSeconds(20), false);
            Assert.AreEqual(WaitKind.Step, wait.Kind);
            Assert.AreEqual("Looking up the Portable Power Drill", wait.Text);
            Assert.AreEqual(WaitKind.Thinking, AssistantChat.Wait(Q("q2", "c1", 0), live, T0.AddSeconds(20), false).Kind, "another question's step");
            Assert.AreEqual(WaitKind.Thinking, AssistantChat.Wait(Q("q1", "c1", 0), live, T0.AddMinutes(3), false).Kind, "a step left over");
        }

        [Test]
        public void AfterTenMinutesWithNoReplyOfferToTryAgain()
        {
            var question = Q("q1", "c1", 0);
            Assert.AreEqual(WaitKind.Thinking, AssistantChat.Wait(question, null, T0.AddMinutes(10), false).Kind);
            var wait = AssistantChat.Wait(question, null, T0.AddMinutes(10).AddSeconds(1), false);
            Assert.AreEqual(WaitKind.Expired, wait.Kind);
            Assert.AreEqual("No reply.", wait.Text);
            Assert.AreEqual("Try again", AssistantChat.TryAgain);
        }

        [Test]
        public void AQuestionNotSentYetWaitsForConnectionAndNeverExpires()
        {
            var pending = Q("q1", "c1", -1, pending: true);
            Assert.AreEqual(WaitKind.Offline, AssistantChat.Wait(pending, null, T0.AddHours(5), true).Kind);
            Assert.AreEqual(AssistantChat.WaitingForConnection, AssistantChat.Wait(pending, null, T0, true).Text);
            Assert.AreEqual(WaitKind.Thinking, AssistantChat.Wait(pending, null, T0.AddHours(5), false).Kind, "online, it is only on its way");
            Assert.IsTrue(AssistantChat.WaitingForSignal(new[] { pending }, true));
            Assert.IsFalse(AssistantChat.WaitingForSignal(new[] { pending }, false));
            Assert.IsFalse(AssistantChat.WaitingForSignal(new[] { Q("q2", "c1", 0) }, true));
        }

        [Test]
        public void TheWaitKeyChangesOnlyWhenALineDoes()
        {
            var waiting = new[] { Q("q1", "c1", 0) };
            var a = AssistantChat.WaitKey(waiting, null, T0.AddMinutes(1), false);
            Assert.AreEqual(a, AssistantChat.WaitKey(waiting, null, T0.AddMinutes(2), false));
            Assert.AreNotEqual(a, AssistantChat.WaitKey(waiting, null, T0.AddMinutes(11), false));
            Assert.AreNotEqual(a, AssistantChat.WaitKey(waiting, new LiveStep("q1", "Looking", T0), T0.AddMinutes(1), false));
        }

        // ---------- list and empty chat ----------

        [Test]
        public void DaysAreTodayYesterdayTheWeekdayThenTheDate()
        {
            var zone = TimeZoneInfo.CreateCustomTimeZone("Gulf", TimeSpan.FromHours(4), "Gulf", "Gulf");
            var now = new DateTime(2026, 12, 12, 8, 0, 0, DateTimeKind.Utc); // Saturday, 12:00 there
            Assert.AreEqual("Today", AssistantChat.DayLabel(now.AddHours(-11), now, zone), "01:00 there");
            Assert.AreEqual("Yesterday", AssistantChat.DayLabel(now.AddHours(-13), now, zone), "23:00 the day before there");
            Assert.AreEqual("Wednesday", AssistantChat.DayLabel(now.AddDays(-3), now, zone));
            Assert.AreEqual("5 Dec", AssistantChat.DayLabel(now.AddDays(-7), now, zone));
            Assert.AreEqual("12 Dec 2025", AssistantChat.DayLabel(now.AddYears(-1), now, zone));
            Assert.AreEqual("Today", AssistantChat.DayLabel(null, now, zone), "still being written");
            Assert.AreEqual("Today", AssistantChat.DayLabel(now.AddMinutes(5), now, zone), "a clock a little ahead");
        }

        [Test]
        public void TheGreetingUsesTheFirstName()
        {
            Assert.AreEqual("Hi, Salem", AssistantChat.Greeting("Salem Al Mansoori"));
            Assert.AreEqual("Hi", AssistantChat.Greeting("  "));
            Assert.AreEqual("Hi", AssistantChat.Greeting(null));
        }

        [Test]
        public void SuggestionsFitTheRole()
        {
            CollectionAssert.AreEqual(new[] { "Which checks need my review?", "Which tools need maintenance?", "Where is the drill?" },
                AssistantChat.Suggestions(UserRole.Technician).ToArray());
            CollectionAssert.AreEqual(AssistantChat.Suggestions(UserRole.Technician).ToArray(), AssistantChat.Suggestions(UserRole.Admin).ToArray());
            CollectionAssert.AreEqual(new[] { "Where is the drill?", "Which tools should I avoid?", "What can you help me with?" },
                AssistantChat.Suggestions(UserRole.Employee).ToArray());
            foreach (var s in AssistantChat.Suggestions(UserRole.Employee)) Assert.IsTrue(AssistantChat.CanSend(s));
        }

        [Test]
        public void TheAssistantIsShelfinderUnlessRenamed()
        {
            Assert.AreEqual("Shelfinder", AssistantChat.AssistantName(null));
            Assert.AreEqual("Shelfinder", AssistantChat.AssistantName("  "));
            Assert.AreEqual("Sami", AssistantChat.AssistantName(" Sami "));
        }
    }
}
