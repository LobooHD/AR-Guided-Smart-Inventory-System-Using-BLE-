using System;
using System.Linq;
using System.Threading.Tasks;
using GP.Core.Domain;
using GP.Core.Policies;
using GP.Core.Services;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// One tool's page. Opened from the lists, or by holding the phone against the tool's tag.
    /// Shows status, condition, holder, last user and the latest two technician notes.
    /// Technicians also get the note editor. The page follows changes made elsewhere (another phone,
    /// the dashboard) while it is open, so its buttons always match the tool as it is now.
    /// </summary>
    public sealed class EquipmentDetailScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private Equipment _item;

        // Bumped every time the page opens or closes. A load that finishes after the person moved on
        // (to another tool, or away) belongs to an older number and is dropped, so it can't
        // overwrite the page with the wrong tool.
        private int _loadToken;

        // The page an issue, return or note save is running for (its load token), or -1. One action
        // at a time per page; the Back button stays usable meanwhile.
        private int _actionToken = -1;

        // The tool the note box was last used for, so a half-written note never follows the person to
        // another tool's page (and gets saved there).
        private string _noteFor;

        private IDisposable _watch;

        private Label _name, _status, _condition, _holder, _lastUser, _location, _serial, _noNotes, _error;
        private VisualElement _notes, _noteEditor;
        private Button _issue, _return, _track, _saveNote, _check;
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
            _check = Q<Button>("check");

            var back = Q<Button>("back");
            BackChevron.AddTo(back);
            back.clicked += () =>
            {
                if (!Router.Back()) Router.Navigate(ScreenId.EquipmentList, clearHistory: true);
            };
            // The buttons float over the foot of the page; the page keeps room for them at its end.
            new BottomDock(Q<ScrollView>("scroll"), Q<VisualElement>("actions"));
            _issue.clicked += () => RunAction(() => _services.Equipment.IssueAsync(_item.Id, _services.CurrentUser));
            _return.clicked += () => RunAction(() => _services.Equipment.ReturnAsync(_item.Id, _services.CurrentUser));
            _saveNote.clicked += SaveNote;
            // Anyone may send a photo for a maintenance check; a technician reviews it on the dashboard.
            _check.clicked += () =>
            {
                if (_item != null) Router.Navigate(ScreenId.MaintenanceCheck, _item.Id);
            };
            _track.clicked += () =>
            {
                if (EquipmentPolicy.CanTrack(_item)) Router.Navigate(ScreenId.Tracking, _item.Id);
            };
        }

        public override async void OnShow(object argument)
        {
            var token = ++_loadToken;
            StopWatching();
            _item = null;
            ShowError(null);
            ShowEmpty();
            SetActionsEnabled(true);

            if (argument is UnknownBeacon)
            {
                ShowError("This tag isn't linked to a tool. Ask your admin.");
                return;
            }
            if (argument is BeaconLookupFailed failed)
            {
                ShowError(failed.Message);
                return;
            }
            if (!(argument is string equipmentId))
            {
                ShowError("No tool selected.");
                return;
            }

            if (_noteFor != equipmentId) _noteMessage.value = string.Empty;
            _noteFor = equipmentId;

            _name.text = "Loading…";
            await LoadSafely(equipmentId, token, "Couldn't load this tool. Check your connection.");
            if (token != _loadToken) return;

            // From here on the page follows the tool. The first answer is the list as it is now, which
            // usually matches what was just loaded and redraws nothing.
            _watch = _services.Equipment.WatchAll(items => OnInventoryChanged(items, equipmentId, token), _ => { });
        }

        public override void OnHide()
        {
            _loadToken++;
            StopWatching();
        }

        private void StopWatching()
        {
            _watch?.Dispose();
            _watch = null;
        }

        // Someone else issued, returned, repaired, renamed or removed the tool while the page was open.
        private void OnInventoryChanged(System.Collections.Generic.IReadOnlyList<Equipment> items, string equipmentId, int token)
        {
            // An action running here reloads by itself when it finishes.
            if (token != _loadToken || _actionToken == token) return;
            var fresh = items.FirstOrDefault(i => i.Id == equipmentId);
            if (fresh == null)
            {
                if (_item == null) return;
                _item = null;
                ShowEmpty();
                ShowError("This tool was removed from the inventory.");
                return;
            }
            if (fresh.HasSameContent(_item)) return;
            _ = LoadSafely(equipmentId, token, "Couldn't refresh this tool. Check your connection.");
        }

        // Nothing from the previous tool stays on screen while the next one loads.
        private void ShowEmpty()
        {
            _name.text = string.Empty;
            foreach (var label in new[] { _holder, _lastUser, _location, _serial }) SetLine(label, null);
            Badges.Clear(_status);
            Badges.Clear(_condition);
            _notes.Clear();
            SetVisible(_noNotes, false);
            SetVisible(_track, false);
            SetVisible(_issue, false);
            SetVisible(_return, false);
            SetVisible(_noteEditor, false);
            SetVisible(_check, false);
        }

        private async Task LoadSafely(string equipmentId, int token, string failureMessage)
        {
            try
            {
                await Load(equipmentId, token);
            }
            catch (Exception e)
            {
                if (token == _loadToken) ShowError(FailureText.ForLoad(e, failureMessage));
            }
        }

        private async Task Load(string equipmentId, int token)
        {
            var item = await _services.Equipment.GetAsync(equipmentId);
            if (token != _loadToken) return;
            var previous = _item;
            _item = item;
            if (item == null)
            {
                ShowEmpty();
                ShowError("This tool was removed from the inventory.");
                return;
            }

            var user = _services.CurrentUser;
            _name.text = item.Name;
            Badges.SetStatus(_status, item);
            Badges.SetCondition(_condition, item.Condition);
            // The status badge already says when it's on the shelf, so only a holder gets a line.
            SetLine(_holder, item.IsIssued ? $"With {(string.IsNullOrEmpty(item.HolderName) ? "someone" : item.HolderName)}" : null);
            SetLine(_lastUser, string.IsNullOrEmpty(item.LastUserName) ? null : $"Last used by {item.LastUserName}");
            SetLine(_serial, string.IsNullOrEmpty(item.SerialNumber) ? null : $"Serial {item.SerialNumber}");

            // Guidance leads to the storage spot, which is the wrong place while someone has the tool.
            SetVisible(_track, EquipmentPolicy.CanTrack(item));
            SetVisible(_issue, EquipmentPolicy.CanIssue(item, user));
            SetVisible(_return, EquipmentPolicy.CanReturn(item, user));
            SetVisible(_noteEditor, EquipmentPolicy.CanWriteConditionNote(user));
            SetVisible(_check, true);
            // One box that changes the condition: "Damaged" on a working tool, "Mark repaired" on a
            // damaged one. Left unticked, the note keeps the condition as it is.
            _noteDamaged.label = item.Condition == EquipmentCondition.Damaged ? "Mark repaired" : "Damaged";
            // A redraw for someone else's change keeps a box the technician just ticked.
            if (previous == null || previous.Id != item.Id || previous.Condition != item.Condition)
                _noteDamaged.value = false;

            // The tool itself is on screen now; a missing place or notes only cost their own line.
            try
            {
                var location = await _services.Equipment.GetLocationAsync(item.LocationId);
                if (token != _loadToken) return;
                SetLine(_location, location == null ? "No storage spot yet."
                    : string.IsNullOrEmpty(location.Zone) ? location.Name : $"{location.Name} · {location.Zone}");
            }
            catch (Exception)
            {
                if (token != _loadToken) return;
                SetLine(_location, "Couldn't load the storage spot.");
            }

            try
            {
                await LoadNotes(item.Id, token);
            }
            catch (Exception e)
            {
                if (token == _loadToken) ShowError(FailureText.ForLoad(e, "Couldn't load the notes. Check your connection."));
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
                var author = string.IsNullOrEmpty(note.AuthorName) ? "Technician" : note.AuthorName;
                var line = new Label($"{when} · {author}: {note.Message}");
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

            // Ticked changes the condition (damages a working tool, repairs a damaged one).
            var damagedNow = _item?.Condition == EquipmentCondition.Damaged;
            var condition = _noteDamaged.value != damagedNow ? EquipmentCondition.Damaged : EquipmentCondition.Good;
            RunAction(async () =>
            {
                await _services.Equipment.AddConditionNoteAsync(_item.Id, _services.CurrentUser, condition, message);
                _noteMessage.value = string.Empty;
            });
        }

        private async void RunAction(Func<Task> action)
        {
            if (_item == null || _actionToken == _loadToken) return;
            var equipmentId = _item.Id;
            var token = _loadToken;
            _actionToken = token;
            ShowError(null);
            // Only the action buttons: the whole page used to be disabled, Back included, so an action
            // stuck on a bad connection left the person with no way off the page.
            SetActionsEnabled(false);

            string failure = null;
            try
            {
                await action();
            }
            catch (Exception e)
            {
                // Repository errors are written for people; anything else gets a generic line.
                failure = FailureText.ForAction(e);
            }
            finally
            {
                if (_actionToken == token) _actionToken = -1;
                if (token == _loadToken) SetActionsEnabled(true);
            }

            if (token != _loadToken) return;
            // Reload either way: after success to show the new state, after a failure because the tool
            // most likely changed under us (someone else issued it first).
            await LoadSafely(equipmentId, token, "Couldn't refresh this tool. Check your connection.");
            if (failure != null && token == _loadToken) ShowError(failure);
        }

        private void SetActionsEnabled(bool enabled)
        {
            _issue.SetEnabled(enabled);
            _return.SetEnabled(enabled);
            _track.SetEnabled(enabled);
            _check.SetEnabled(enabled);
            _noteEditor.SetEnabled(enabled);
        }

        // A detail line shows only when it has something to say.
        private static void SetLine(Label label, string text)
        {
            label.text = text ?? string.Empty;
            SetVisible(label, !string.IsNullOrEmpty(text));
        }

        private void ShowError(string message)
        {
            _error.text = message ?? string.Empty;
            SetVisible(_error, !string.IsNullOrEmpty(message));
        }
    }
}
