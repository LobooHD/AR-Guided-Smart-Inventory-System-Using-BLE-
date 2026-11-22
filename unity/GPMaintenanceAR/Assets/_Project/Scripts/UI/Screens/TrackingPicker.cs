using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Policies;
using GP.Core.Services;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// The Find screen's first step: the tools that can be found, a search box, and for each row
    /// how near the tool is right now. It follows the tool list and draws the picker; the screen
    /// is told which tool was picked and whenever the list changed.
    /// </summary>
    internal sealed class TrackingPicker
    {
        private readonly ScreenServices _services;
        private readonly Action<IReadOnlyList<Equipment>> _onInventory;
        private readonly Action _onRestart;
        private readonly VisualElement _scan;
        private readonly Label _scanText, _message;
        private readonly TextField _search;
        private readonly Button _action;
        private readonly BluetoothAccessButton _allow;
        private readonly EquipmentListBinder _binder;
        private Action _onAction;
        // True while the message is about the list itself (loading, nothing matches), so the list
        // arriving or the search changing may clear it. Any other message stays.
        private bool _messageIsAboutList;
        private IReadOnlyList<Equipment> _trackable = Array.Empty<Equipment>();
        private IDisposable _watch;

        /// <param name="onInventory">Told the whole tool list every time it changes.</param>
        /// <param name="onRestart">Shows the picker from the start again, after "Try again".</param>
        public TrackingPicker(VisualElement root, ScreenServices services, VisualTreeAsset rowLayout,
            Action<Equipment> onPicked, Action<IReadOnlyList<Equipment>> onInventory, Action onRestart)
        {
            _services = services;
            _onInventory = onInventory;
            _onRestart = onRestart;
            _message = root.Q<Label>("picker-message");
            // It can quote a tool's name or what was typed in the search box: text, never formatting.
            _message.enableRichText = false;
            _action = root.Q<Button>("picker-action");
            _action.clicked += () => _onAction?.Invoke();
            _allow = new BluetoothAccessButton(root.Q<Button>("picker-allow-bluetooth"), services);
            _scan = root.Q<VisualElement>("picker-scan");
            _scanText = root.Q<Label>("picker-scan-text");
            _search = root.Q<TextField>("picker-search");
            _binder = new EquipmentListBinder(root.Q<ListView>("picker-list"), rowLayout, onPicked, Signal);
            _search.RegisterValueChangedCallback(_ => ShowTrackable());
        }

        /// <summary>How many of the tools on the list the phone hears right now.</summary>
        public int Heard => _services.Nearby.Nearest(int.MaxValue).Count(r => _trackable.Any(t => t.BeaconId == r.BeaconId));

        /// <summary>Shows the list, with <paramref name="message"/> above it when there is one, and starts following the tools.</summary>
        public void Open(string message)
        {
            // The first answer can take a moment on a slow connection; an empty list alone looks broken.
            var starting = _watch == null;
            if (message != null) ShowMessage(message);
            else if (starting) ShowListMessage("Loading tools…");
            else
            {
                ShowMessage(null);
                ShowTrackable();
            }
            ShowScanState();
            _watch ??= _services.Equipment.WatchAll(
                items =>
                {
                    _trackable = items.Where(EquipmentPolicy.CanTrack).OrderBy(i => i.Name).ToList();
                    ShowTrackable();
                    _onInventory(items);
                },
                e => ShowMessage(FailureText.ForLoad(e, ToolText.ListFailed), "Try again", Resubscribe));
        }

        /// <summary>Stops following the tools, for when the screen is left.</summary>
        public void Stop()
        {
            _watch?.Dispose();
            _watch = null;
        }

        /// <summary>Redraws the rows: how near each tool is changes without the list changing.</summary>
        public void RefreshRows() => _binder.Refresh();

        /// <summary>The line that says whether the phone can look for tools, and the button that allows it.</summary>
        public void ShowScanState()
        {
            ScanState.Show(_scan, _scanText, _services.Beacons, Heard);
            _allow.Refresh();
        }

        /// <summary>Stays until the picker is opened again, whatever the list does meanwhile.</summary>
        public void ShowMessage(string message, string actionText = null, Action action = null)
        {
            _messageIsAboutList = false;
            _message.text = message ?? string.Empty;
            SetVisible(_message, !string.IsNullOrEmpty(message));
            _onAction = action;
            if (actionText != null) _action.text = actionText;
            SetVisible(_action, action != null);
        }

        // A list the server stopped sending never starts again by itself.
        private void Resubscribe()
        {
            Stop();
            _onRestart();
        }

        private void ShowTrackable()
        {
            var term = (_search.value ?? string.Empty).Trim();
            var shown = _trackable.Where(e => EquipmentSearch.Matches(e, term)).ToList();
            _binder.Show(shown);
            if (_trackable.Count == 0) ShowListMessage("No tools can be found yet. Ask your admin to set them up.");
            else if (shown.Count == 0) ShowListMessage($"No tool matches \"{term}\".", "Clear search", () => _search.value = string.Empty);
            else if (_messageIsAboutList) ShowMessage(null);
        }

        // The right-hand column of a row: how near the tool is right now. Nothing at all for a tool
        // without a tag, or while the phone can't look: a word there would only be noise.
        private void Signal(Label label, Equipment item)
        {
            if (string.IsNullOrEmpty(item.BeaconId) || !ScanState.CanScan(_services.Beacons))
            {
                Badges.Clear(label);
                return;
            }
            var reading = _services.Nearby.ReadingOf(item.BeaconId);
            if (!reading.HasValue) Badges.SetText(label, "Not nearby", Badges.Tone.Muted);
            else Badges.SetText(label, BeaconText.Short(reading.Value),
                reading.Value.Proximity == BeaconProximity.Far ? Badges.Tone.Warning : Badges.Tone.Good);
        }

        // About the list itself (loading, nothing matches): the list clears it when it has rows again.
        private void ShowListMessage(string message, string actionText = null, Action action = null)
        {
            ShowMessage(message, actionText, action);
            _messageIsAboutList = true;
        }

        private static void SetVisible(VisualElement element, bool visible) => element.EnableInClassList("gp-hidden", !visible);
    }
}
