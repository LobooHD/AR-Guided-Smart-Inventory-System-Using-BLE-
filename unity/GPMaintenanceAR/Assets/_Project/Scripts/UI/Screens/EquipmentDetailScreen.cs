using System;
using System.Collections.Generic;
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
    /// Shows where the tool is, who has it and the latest two technician notes, and one main button:
    /// borrow it or return it. When there is no such button the page says why. Technicians also get
    /// the note editor. The page follows changes made elsewhere (another phone, the dashboard) while
    /// it is open, so its buttons always match the tool as it is now. Whatever goes wrong is said
    /// right above the buttons, with a way on: try again, or back to the list.
    /// This class loads, follows and acts; <see cref="EquipmentDetailView"/> draws.
    /// </summary>
    public sealed class EquipmentDetailScreen : ScreenController
    {
        private const string OpenFailed = "Check the phone's internet, then try again.";
        private const string RefreshFailed = "We couldn't update this page. Check the phone's internet.";
        // How long "Opening…" may stand before the page admits it is slow.
        private const long SlowAfterMs = 8000;

        private readonly ScreenServices _services;
        private EquipmentDetailView _view;
        private Equipment _item;
        private object _argument;

        // Bumped every time the page opens or closes. A load that finishes after the person moved on
        // (to another tool, or away) belongs to an older number and is dropped, so it can't
        // overwrite the page with the wrong tool.
        private int _loadToken;

        // True from opening a tool until its first answer, good or bad.
        private bool _opening;

        // The page a borrow, return or note save is running for (its load token), or -1. One action
        // at a time per page; the Back button stays usable meanwhile.
        private int _actionToken = -1;

        // The tool the note box was last used for, so a half-written note never follows the person to
        // another tool's page (and gets saved there).
        private string _noteFor;

        private IDisposable _watch;

        public EquipmentDetailScreen(ScreenServices services) => _services = services;

        protected override void Bind()
        {
            _view = new EquipmentDetailView(Root, SaveNote);
            _view.Back.clicked += () =>
            {
                if (!Router.Back()) Router.Navigate(ScreenId.EquipmentList, clearHistory: true);
            };
            _view.Issue.clicked += () => RunAction(() => _services.Equipment.IssueAsync(_item.Id, _services.CurrentUser),
                _view.Issue, "Borrowing…", "You have this tool now. Come back to this page to return it.", _view.ShowNotice);
            _view.Return.clicked += () => RunAction(() => _services.Equipment.ReturnAsync(_item.Id, _services.CurrentUser),
                _view.Return, "Returning…", "Returned. Thank you.", _view.ShowNotice);
            _view.Track.clicked += () =>
            {
                if (EquipmentPolicy.CanTrack(_item)) Router.Navigate(ScreenId.Tracking, _item.Id);
            };
            _view.Retry.clicked += () => OnShow(_argument);
            _view.SeeAll.clicked += () => Router.Navigate(ScreenId.EquipmentList, clearHistory: true);
        }

        public override async void OnShow(object argument)
        {
            var token = ++_loadToken;
            _argument = argument;
            _opening = false;
            StopWatching();
            _item = null;
            _view.ShowNotice(null);
            _view.Editor.ShowMessage(null, false);
            _view.ShowEmpty();
            _view.SetActionsEnabled(true);

            if (argument is UnknownBeacon)
            {
                _view.ShowDeadEnd("Tool not found", "This tag isn't set up for a tool yet. Ask your admin to add it.", canRetry: false);
                return;
            }
            if (argument is BeaconLookupFailed failed)
            {
                _view.ShowDeadEnd("We couldn't open this tool", failed.Message, canRetry: false);
                return;
            }
            if (!(argument is string equipmentId))
            {
                _view.ShowDeadEnd("Tool not found", "We couldn't open that tool. Pick it from the list again.", canRetry: false);
                return;
            }

            if (_noteFor != equipmentId) _view.Editor.ClearText();
            _noteFor = equipmentId;

            _view.ShowEmpty("Opening…");
            _opening = true;
            // With no connection and nothing saved on the phone the answer never comes, and
            // "Opening…" alone would stand there for good.
            Root.schedule.Execute(() =>
            {
                if (token == _loadToken && _opening) _view.ShowNotice("This is taking a while. Check the phone's internet.", false);
            }).ExecuteLater(SlowAfterMs);

            await LoadSafely(equipmentId, token);
            if (token != _loadToken) return;
            _opening = false;

            // From here on the page follows the tool. The first answer is the list as it is now, which
            // usually matches what was just loaded and redraws nothing. A page that failed to open
            // opens by itself as soon as the list arrives.
            _watch = _services.Equipment.WatchAll(items => OnInventoryChanged(items, equipmentId, token), e =>
            {
                if (token == _loadToken && _item != null)
                    _view.ShowNotice(FailureText.ForLoad(e, "This page has stopped updating. Go back and open the tool again."));
            });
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

        // Someone else borrowed, returned, repaired, renamed or removed the tool while the page was open.
        private void OnInventoryChanged(IReadOnlyList<Equipment> items, string equipmentId, int token)
        {
            // An action running here reloads by itself when it finishes.
            if (token != _loadToken || _actionToken == token) return;
            var fresh = items.FirstOrDefault(i => i.Id == equipmentId);
            if (fresh == null)
            {
                if (_item == null) return;
                _item = null;
                ShowRemoved();
                return;
            }
            if (fresh.HasSameContent(_item)) return;
            _ = LoadSafely(equipmentId, token);
        }

        private void ShowRemoved() =>
            _view.ShowDeadEnd("Tool removed", "This tool isn't on the list any more.", canRetry: false);

        private async Task LoadSafely(string equipmentId, int token)
        {
            try
            {
                await Load(equipmentId, token);
            }
            catch (Exception e)
            {
                if (token != _loadToken) return;
                // Nothing on screen yet: the whole page failed. Otherwise the tool stays up, a little old.
                if (_item == null) _view.ShowDeadEnd("We couldn't open this tool", FailureText.ForLoad(e, OpenFailed), canRetry: true);
                else _view.ShowNotice(FailureText.ForLoad(e, RefreshFailed));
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
                ShowRemoved();
                return;
            }

            // A page that loads after "This is taking a while" or a failed try has nothing left to say.
            _view.ShowNotice(null);
            _view.ShowTool(item, _services.CurrentUser);
            // A redraw for someone else's change keeps the "Damaged" the technician just picked.
            if (previous == null || previous.Id != item.Id || previous.Condition != item.Condition)
                _view.Editor.SetCurrent(item.Condition);

            // The tool itself is on screen now; a missing place or notes only cost their own line.
            try
            {
                var location = await _services.Equipment.GetLocationAsync(item.LocationId);
                if (token != _loadToken) return;
                _view.ShowLocation(location == null ? "No storage place set yet" : $"Kept at {ToolText.Place(location)}");
            }
            catch (Exception)
            {
                if (token != _loadToken) return;
                _view.ShowLocation("We couldn't show where it's kept.");
            }

            try
            {
                var notes = await _services.Equipment.GetLatestNotesAsync(item.Id, EquipmentPolicy.NotesShownOnEquipmentPage);
                if (token == _loadToken) _view.ShowNotes(notes);
            }
            catch (Exception e)
            {
                if (token == _loadToken) _view.ShowNotice(FailureText.ForLoad(e, "We couldn't load the notes. Check the phone's internet."));
            }
        }

        private void SaveNote(EquipmentCondition condition, string message) =>
            RunAction(async () =>
            {
                await _services.Equipment.AddConditionNoteAsync(_item.Id, _services.CurrentUser, condition, message);
                _view.Editor.ClearText();
            }, _view.Editor.SaveButton, "Saving…", "Note saved.", _view.Editor.ShowMessage);

        // <paramref name="say"/> shows the outcome next to the button that was pressed.
        private async void RunAction(Func<Task> action, Button button, string busyText, string doneText, Action<string, bool> say)
        {
            if (_item == null || _actionToken == _loadToken) return;
            var equipmentId = _item.Id;
            var token = _loadToken;
            _actionToken = token;
            _view.ShowNotice(null);
            _view.Editor.ShowMessage(null, false);
            _view.SetActionsEnabled(false);
            // A greyed button alone looks broken on a slow connection; the word says it is working.
            var idleText = button.text;
            button.text = busyText;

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
                button.text = idleText;
                if (token == _loadToken) _view.SetActionsEnabled(true);
            }

            if (token != _loadToken) return;
            // Reload either way: after success to show the new state, after a failure because the tool
            // most likely changed under us (someone else borrowed it first).
            await LoadSafely(equipmentId, token);
            if (token != _loadToken) return;
            // Said after the reload, so the redraw can't wipe it: what went wrong, or that it worked.
            say(failure ?? doneText, failure != null);
        }
    }
}
