using System;
using System.Collections.Generic;
using GP.Core.Domain;
using GP.Core.Policies;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// What a tool's page draws (EquipmentDetail.uxml): the tool's card, its notes, the note editor,
    /// the notice above the buttons and the buttons themselves. It only draws what it is given;
    /// loading, following the tool and running the buttons is <see cref="EquipmentDetailScreen"/>.
    /// A line with nothing to say takes no room, so the page never shows an empty label.
    /// </summary>
    internal sealed class EquipmentDetailView
    {
        private readonly Label _name, _status, _condition, _holder, _lastUser, _location, _serial, _noNotes, _reason, _notice;
        private readonly VisualElement _summary, _notesCard, _notes;

        public EquipmentDetailView(VisualElement root, Action<EquipmentCondition, string> onSaveNote)
        {
            _name = root.Q<Label>("name");
            _summary = root.Q<VisualElement>("summary");
            _status = root.Q<Label>("status");
            _condition = root.Q<Label>("condition");
            _holder = root.Q<Label>("holder");
            _lastUser = root.Q<Label>("last-user");
            _location = root.Q<Label>("location");
            _serial = root.Q<Label>("serial");
            _notesCard = root.Q<VisualElement>("notes-card");
            _notes = root.Q<VisualElement>("notes");
            _noNotes = root.Q<Label>("no-notes");
            _reason = root.Q<Label>("reason");
            _notice = root.Q<Label>("error");
            Back = root.Q<Button>("back");
            Issue = root.Q<Button>("issue");
            Return = root.Q<Button>("return");
            Track = root.Q<Button>("track");
            Retry = root.Q<Button>("retry");
            SeeAll = root.Q<Button>("see-all");
            Editor = new NoteEditor(root, onSaveNote);
        }

        public Button Back { get; }
        public Button Issue { get; }
        public Button Return { get; }
        public Button Track { get; }
        public Button Retry { get; }
        public Button SeeAll { get; }
        public NoteEditor Editor { get; }

        /// <summary>Nothing from the previous tool stays on screen while the next one loads.</summary>
        public void ShowEmpty(string title = null)
        {
            _name.text = title ?? string.Empty;
            foreach (var label in new[] { _holder, _lastUser, _location, _serial, _reason }) SetText(label, null);
            Badges.Clear(_status);
            Badges.Clear(_condition);
            _notes.Clear();
            foreach (var element in new VisualElement[] { _summary, _notesCard, _noNotes, Track, Issue, Return, Retry, SeeAll })
                SetVisible(element, false);
            Editor.SetVisible(false);
        }

        /// <summary>No tool to show. Never only a message: there is always a button that leads somewhere.</summary>
        public void ShowDeadEnd(string title, string message, bool canRetry)
        {
            ShowEmpty(title);
            ShowNotice(message);
            SetVisible(Retry, canRetry);
            SetVisible(SeeAll, true);
        }

        /// <summary>The tool's card and the buttons <paramref name="user"/> may use on it.</summary>
        public void ShowTool(Equipment item, UserProfile user)
        {
            _name.text = item.Name;
            SetVisible(Retry, false);
            SetVisible(SeeAll, false);
            SetVisible(_summary, true);
            SetVisible(_notesCard, true);
            Badges.SetPrimary(_status, item);
            Badges.SetDamagedWhileOut(_condition, item);

            var mine = item.IsIssued && user != null && item.HolderUid == user.Uid;
            var holder = string.IsNullOrEmpty(item.HolderName) ? "someone" : item.HolderName;
            SetText(_holder, mine ? "You have this tool" : item.IsIssued ? $"With {holder}" : null);
            // While someone has the tool, "last used by" would name the person before them.
            SetText(_lastUser, item.IsIssued || string.IsNullOrEmpty(item.LastUserName) ? null : $"Last used by {item.LastUserName}");
            SetText(_serial, string.IsNullOrEmpty(item.SerialNumber) ? null : $"Serial number {item.SerialNumber}");

            var canIssue = EquipmentPolicy.CanIssue(item, user);
            var canReturn = EquipmentPolicy.CanReturn(item, user);
            SetVisible(Issue, canIssue);
            SetVisible(Return, canReturn);
            SetVisible(Track, EquipmentPolicy.CanTrack(item));
            // Why there is no main button, where the card doesn't already say it ("With Sara").
            SetText(_reason, canIssue || canReturn || item.IsIssued || item.Condition != EquipmentCondition.Damaged
                ? null : "This tool is damaged, so it can't be borrowed until it's repaired.");
            Editor.SetVisible(EquipmentPolicy.CanWriteConditionNote(user));
        }

        /// <summary>Where the tool is kept, or that the page couldn't find out.</summary>
        public void ShowLocation(string text) => SetText(_location, text);

        public void ShowNotes(IReadOnlyList<ConditionNote> notes)
        {
            _notes.Clear();
            foreach (var note in notes)
            {
                var author = string.IsNullOrEmpty(note.AuthorName) ? "A technician" : note.AuthorName;
                var meta = new Label($"{author}, {ToolText.NoteWhen(note.CreatedAt, DateTime.Now)}");
                meta.AddToClassList("gp-note-meta");
                // Shown exactly as typed: a "<b>" in a note is text, not formatting.
                var message = new Label(note.Message) { enableRichText = false };
                message.AddToClassList("gp-label");
                var block = new VisualElement();
                block.AddToClassList("gp-note");
                block.Add(meta);
                block.Add(message);
                _notes.Add(block);
            }
            SetVisible(_noNotes, notes.Count == 0);
        }

        /// <summary>The box above the buttons: red-tinted for something that went wrong, plain for good news.</summary>
        public void ShowNotice(string message, bool isError = true)
        {
            _notice.text = message ?? string.Empty;
            _notice.EnableInClassList("gp-notice--info", !isError);
            SetVisible(_notice, !string.IsNullOrEmpty(message));
        }

        /// <summary>Only the action buttons, never Back: a save stuck on a bad connection must not trap the person on the page.</summary>
        public void SetActionsEnabled(bool enabled)
        {
            Issue.SetEnabled(enabled);
            Return.SetEnabled(enabled);
            Track.SetEnabled(enabled);
            Editor.SetEnabled(enabled);
        }

        private static void SetText(Label label, string text)
        {
            label.text = text ?? string.Empty;
            SetVisible(label, !string.IsNullOrEmpty(text));
        }

        private static void SetVisible(VisualElement element, bool visible) => element.EnableInClassList("gp-hidden", !visible);
    }
}
