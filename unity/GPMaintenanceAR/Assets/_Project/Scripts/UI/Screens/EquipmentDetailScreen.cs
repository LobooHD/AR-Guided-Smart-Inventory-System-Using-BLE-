using System;
using System.Threading.Tasks;
using GP.Core.Domain;
using GP.Core.Policies;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// One tool's page. Opened from the list or straight from an NFC scan.
    /// Shows status, condition, holder, last user and the latest two technician notes.
    /// Technicians also get the note editor.
    /// </summary>
    public sealed class EquipmentDetailScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private Equipment _item;

        private Label _name, _status, _condition, _holder, _lastUser, _location, _serial, _noNotes, _error;
        private VisualElement _notes, _noteEditor;
        private Button _issue, _return, _track, _saveNote;
        private Toggle _noteDamaged;
        private TextField _noteMessage;

        public EquipmentDetailScreen(ScreenServices services) => _services = services;

        protected override void Bind()
        {
            _name = Q<Label>("name");
            _status = Q<Label>("status");
            _condition = Q<Label>("condition");
            _holder = Q<Label>("holder");
            _lastUser = Q<Label>("last-user");
            _location = Q<Label>("location");
            _serial = Q<Label>("serial");
            _notes = Q<VisualElement>("notes");
            _noNotes = Q<Label>("no-notes");
            _noteEditor = Q<VisualElement>("note-editor");
            _noteDamaged = Q<Toggle>("note-damaged");
            _noteMessage = Q<TextField>("note-message");
            _error = Q<Label>("error");
            _issue = Q<Button>("issue");
            _return = Q<Button>("return");
            _track = Q<Button>("track");
            _saveNote = Q<Button>("note-save");

            Q<Button>("back").clicked += () =>
            {
                if (!Router.Back()) Router.Navigate(ScreenId.EquipmentList, clearHistory: true);
            };
            _issue.clicked += () => RunAction(() => _services.Equipment.IssueAsync(_item.Id, _services.CurrentUser));
            _return.clicked += () => RunAction(() => _services.Equipment.ReturnAsync(_item.Id, _services.CurrentUser));
            _saveNote.clicked += SaveNote;
            _track.clicked += () =>
            {
                if (_item != null) Router.Navigate(ScreenId.Tracking, _item.Id);
            };
        }

        public override async void OnShow(object argument)
        {
            ShowError(null);
            _item = null;
            SetVisible(_track, false);
            SetVisible(_issue, false);
            SetVisible(_return, false);
            if (!(argument is string equipmentId))
            {
                ShowError("No tool selected.");
                return;
            }

            try
            {
                await Load(equipmentId);
            }
            catch (Exception)
            {
                ShowError("Couldn't load this tool. Check your connection.");
            }
        }

        private async Task Load(string equipmentId)
        {
            _item = await _services.Equipment.GetAsync(equipmentId);
            if (_item == null)
            {
                ShowError("This tag isn't linked to any tool.");
                return;
            }

            var user = _services.CurrentUser;
            SetVisible(_track, true);
            _name.text = _item.Name;
            Badges.SetStatus(_status, _item.Status);
            Badges.SetCondition(_condition, _item.Condition);
            _holder.text = _item.IsIssued ? $"With: {_item.HolderName}" : "In storage";
            _lastUser.text = $"Last user: {_item.LastUserName ?? "nobody yet"}";
            _serial.text = $"Serial: {_item.SerialNumber}";

            var location = await _services.Equipment.GetLocationAsync(_item.LocationId);
            _location.text = location == null ? string.Empty : $"Kept at: {location.Name} ({location.Zone})";

            SetVisible(_issue, EquipmentPolicy.CanIssue(_item, user));
            SetVisible(_return, EquipmentPolicy.CanReturn(_item, user));
            SetVisible(_noteEditor, EquipmentPolicy.CanWriteConditionNote(user));
            _noteDamaged.value = _item.Condition == EquipmentCondition.Damaged;

            await LoadNotes();
        }

        private async Task LoadNotes()
        {
            var notes = await _services.Equipment.GetLatestNotesAsync(_item.Id, EquipmentPolicy.NotesShownOnEquipmentPage);
            _notes.Clear();
            foreach (var note in notes)
            {
                var when = note.CreatedAt?.ToLocalTime().ToString("dd MMM, HH:mm") ?? "just now";
                var line = new Label($"{when} · {note.AuthorName}: {note.Message}");
                line.AddToClassList("gp-label--muted");
                line.style.whiteSpace = WhiteSpace.Normal;
                _notes.Add(line);
            }
            SetVisible(_noNotes, notes.Count == 0);
        }

        private void SaveNote()
        {
            var message = _noteMessage.value?.Trim() ?? string.Empty;
            if (message.Length == 0)
            {
                ShowError("Write a short note first.");
                return;
            }

            var condition = _noteDamaged.value ? EquipmentCondition.Damaged : EquipmentCondition.Good;
            RunAction(async () =>
            {
                await _services.Equipment.AddConditionNoteAsync(_item.Id, _services.CurrentUser, condition, message);
                _noteMessage.value = string.Empty;
            });
        }

        private async void RunAction(Func<Task> action)
        {
            if (_item == null) return;
            ShowError(null);
            Root.SetEnabled(false);
            try
            {
                await action();
                await Load(_item.Id);
            }
            catch (Exception e)
            {
                // Repository errors are already written for people; anything else gets a generic line.
                ShowError(e is InvalidOperationException || e is ArgumentException ? e.Message : "That didn't go through. Try again.");
            }
            finally
            {
                Root.SetEnabled(true);
            }
        }

        private void ShowError(string message)
        {
            _error.text = message ?? string.Empty;
            SetVisible(_error, !string.IsNullOrEmpty(message));
        }
    }
}
