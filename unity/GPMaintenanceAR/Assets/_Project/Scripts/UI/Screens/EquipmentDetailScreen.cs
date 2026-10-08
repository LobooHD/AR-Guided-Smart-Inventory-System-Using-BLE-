using System;
using System.Threading.Tasks;
using GP.Core.Domain;
using GP.Core.Policies;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// One tool's page. Opened from the lists, or by holding the phone against the tool's beacon.
    /// Shows status, condition, holder, last user and the latest two technician notes.
    /// Technicians also get the note editor.
    /// </summary>
    public sealed class EquipmentDetailScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private Equipment _item;

        // Bumped every time the page opens or closes. A load that finishes after the person moved on
        // (to another tool, or away) belongs to an older number and is dropped, so it can't
        // overwrite the page with the wrong tool.
        private int _loadToken;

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
                if (EquipmentPolicy.CanTrack(_item)) Router.Navigate(ScreenId.Tracking, _item.Id);
            };
        }

        public override async void OnShow(object argument)
        {
            var token = ++_loadToken;
            _item = null;
            ShowError(null);
            ShowEmpty();

            if (argument is UnknownBeacon)
            {
                ShowError("This beacon isn't linked to any tool yet. Ask your admin to register it.");
                return;
            }
            if (!(argument is string equipmentId))
            {
                ShowError("No tool selected.");
                return;
            }

            _name.text = "Loading...";
            await LoadSafely(equipmentId, token, "Couldn't load this tool. Check your connection.");
        }

        public override void OnHide()
        {
            _loadToken++;
        }

        // Nothing from the previous tool stays on screen while the next one loads.
        private void ShowEmpty()
        {
            foreach (var label in new[] { _name, _holder, _lastUser, _location, _serial }) label.text = string.Empty;
            _status.text = string.Empty;
            _condition.text = string.Empty;
            _notes.Clear();
            SetVisible(_noNotes, false);
            SetVisible(_track, false);
            SetVisible(_issue, false);
            SetVisible(_return, false);
            SetVisible(_noteEditor, false);
        }

        private async Task LoadSafely(string equipmentId, int token, string failureMessage)
        {
            try
            {
                await Load(equipmentId, token);
            }
            catch (Exception)
            {
                if (token == _loadToken) ShowError(failureMessage);
            }
        }

        private async Task Load(string equipmentId, int token)
        {
            var item = await _services.Equipment.GetAsync(equipmentId);
            if (token != _loadToken) return;
            _item = item;
            if (item == null)
            {
                ShowEmpty();
                ShowError("This tool was removed from the inventory.");
                return;
            }

            var user = _services.CurrentUser;
            _name.text = item.Name;
            Badges.SetStatus(_status, item.Status);
            Badges.SetCondition(_condition, item.Condition);
            _holder.text = item.IsIssued ? $"With: {item.HolderName ?? "someone"}" : "In storage";
            _lastUser.text = $"Last user: {item.LastUserName ?? "nobody yet"}";
            _serial.text = $"Serial: {item.SerialNumber}";

            // Guidance leads to the storage spot, which is the wrong place while someone has the tool.
            SetVisible(_track, EquipmentPolicy.CanTrack(item));
            SetVisible(_issue, EquipmentPolicy.CanIssue(item, user));
            SetVisible(_return, EquipmentPolicy.CanReturn(item, user));
            SetVisible(_noteEditor, EquipmentPolicy.CanWriteConditionNote(user));
            _noteDamaged.value = item.Condition == EquipmentCondition.Damaged;

            var location = await _services.Equipment.GetLocationAsync(item.LocationId);
            if (token != _loadToken) return;
            _location.text = location == null ? "Storage spot not set yet." : $"Kept at: {location.Name} ({location.Zone})";

            try
            {
                await LoadNotes(item.Id, token);
            }
            catch (Exception)
            {
                if (token == _loadToken) ShowError("Couldn't load the notes. Check your connection.");
            }
        }

        private async Task LoadNotes(string equipmentId, int token)
        {
            var notes = await _services.Equipment.GetLatestNotesAsync(equipmentId, EquipmentPolicy.NotesShownOnEquipmentPage);
            if (token != _loadToken) return;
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
            var equipmentId = _item.Id;
            var token = _loadToken;
            ShowError(null);
            Root.SetEnabled(false);

            string failure = null;
            try
            {
                await action();
            }
            catch (Exception e)
            {
                // Repository errors are already written for people; anything else gets a generic line.
                failure = e is InvalidOperationException || e is ArgumentException ? e.Message : "That didn't go through. Try again.";
            }
            finally
            {
                Root.SetEnabled(true);
            }

            if (token != _loadToken) return;
            // Reload either way: after success to show the new state, after a failure because the tool
            // most likely changed under us (someone else issued it first).
            await LoadSafely(equipmentId, token, "Couldn't refresh this tool. Check your connection.");
            if (failure != null && token == _loadToken) ShowError(failure);
        }

        private void ShowError(string message)
        {
            _error.text = message ?? string.Empty;
            SetVisible(_error, !string.IsNullOrEmpty(message));
        }
    }
}
