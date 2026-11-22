using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Domain;
using GP.Core.Services;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// Home: who you are, how many tools there are in each group (same rules as the Tools tab and
    /// the dashboard; each number opens that group), the tools you have out (only when you have
    /// some), and the tools near you right now. When the phone can't look for tools, that section
    /// says why and what to do. Signing out is at the bottom and asks first.
    /// </summary>
    public sealed class HomeScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private Label _greeting, _role, _summary, _scanHint, _holdHint, _myTitle;
        private VisualElement _scanState, _nearby, _myEquipment, _myList, _signOutConfirm;
        private Button _retry, _signOut;
        private ScrollView _scroll;
        private BluetoothAccessButton _allowBluetooth;
        private readonly Dictionary<StatusTab, Label> _counts = new Dictionary<StatusTab, Label>();
        private IDisposable _watch;
        private IReadOnlyList<Equipment> _items = Array.Empty<Equipment>();
        private string _shownNearby;
        private IVisualElementScheduledItem _scanCheck;

        // Enough to cover one shelf; the full list is in the Tools tab.
        private const int NearbyShown = 5;

        public HomeScreen(ScreenServices services) => _services = services;

        protected override void Bind()
        {
            _greeting = Q<Label>("greeting");
            _role = Q<Label>("role");
            _summary = Q<Label>("summary");
            _retry = Q<Button>("retry");
            _scanState = Q<VisualElement>("scan-state");
            _scanHint = Q<Label>("scan-hint");
            _holdHint = Q<Label>("hold-hint");
            _allowBluetooth = new BluetoothAccessButton(Q<Button>("allow-bluetooth"), _services);
            _nearby = Q<VisualElement>("nearby");
            _myEquipment = Q<VisualElement>("my-equipment");
            _myTitle = Q<Label>("my-title");
            _myList = Q<VisualElement>("my-list");
            _scroll = Q<ScrollView>(null);
            _signOut = Q<Button>("sign-out");
            _signOutConfirm = Q<VisualElement>("sign-out-confirm");
            foreach (var tab in new[] { StatusTab.All, StatusTab.Active, StatusTab.Idle, StatusTab.Maintenance })
            {
                var name = tab.ToString().ToLowerInvariant();
                var label = Q<Label>($"count-{name}");
                if (label != null) _counts[tab] = label;
                var tile = Q<Button>($"open-{name}");
                // The same as tapping the Tools tab and then that group.
                if (tile != null) tile.clicked += () => Router.Navigate(ScreenId.EquipmentList, tab, clearHistory: true);
            }
            _retry.clicked += Subscribe;
            _signOut.clicked += () => AskToSignOut(true);
            Q<Button>("sign-out-no").clicked += () => AskToSignOut(false);
            Q<Button>("sign-out-yes").clicked += SignOut;
            TabBar.Bind(Root, Router, ScreenId.Home);

            // Bluetooth and Location can be switched off and on from the quick settings without the app
            // pausing and without any reading to say so, so the scan line is also checked every
            // second while Home is open (it only redraws when something changed).
            _scanCheck = Root.schedule.Execute(ShowNearby).Every(1000);
            _scanCheck.Pause();
        }

        public override void OnShow(object argument)
        {
            var user = _services.CurrentUser;
            _greeting.text = user == null || string.IsNullOrWhiteSpace(user.DisplayName) ? "Hello" : $"Hello, {user.DisplayName}";
            _role.text = user == null ? string.Empty : ToolText.Role(user.Role);
            AskToSignOut(false);
            _shownNearby = null;
            _services.Nearby.Changed += ShowNearby;
            ShowNearby();
            _scanCheck.Resume();
            SetVisible(_myEquipment, false);
            Subscribe();
        }

        public override void OnHide()
        {
            _scanCheck.Pause();
            _services.Nearby.Changed -= ShowNearby;
            _watch?.Dispose();
            _watch = null;
        }

        // Also what "Try again" does: a list the server stopped sending never starts again by itself.
        private void Subscribe()
        {
            _watch?.Dispose();
            ShowError(null);
            foreach (var label in _counts.Values) label.text = "–";
            _watch = _services.Equipment.WatchAll(
                items =>
                {
                    ShowError(null);
                    // Same rules as the Tools tab and the dashboard (EquipmentTabs).
                    foreach (var pair in _counts) pair.Value.text = (EquipmentTabs.Count(items, pair.Key) ?? 0).ToString();
                    _items = items;
                    ShowMine(_services.CurrentUser);
                    _shownNearby = null;
                    ShowNearby();
                },
                e =>
                {
                    // Don't leave old numbers up as if they were current.
                    foreach (var label in _counts.Values) label.text = "–";
                    ShowError(FailureText.ForLoad(e, ToolText.ListFailed));
                });
        }

        private void ShowError(string message)
        {
            _summary.text = message ?? string.Empty;
            SetVisible(_summary, !string.IsNullOrEmpty(message));
            SetVisible(_retry, !string.IsNullOrEmpty(message));
        }

        // Only shown when the signed-in person actually has tools out.
        private void ShowMine(UserProfile user)
        {
            // Without a signed-in user "mine" would match every tool nobody holds (null == null).
            var mine = user == null ? new List<Equipment>() : _items.Where(i => i.IsIssued && i.HolderUid == user.Uid).OrderBy(i => i.Name).ToList();
            SetVisible(_myEquipment, mine.Count > 0);
            _myList.Clear();
            if (mine.Count == 0) return;
            _myTitle.text = $"Tools you have ({mine.Count})";
            foreach (var item in mine)
            {
                var damaged = EquipmentTabs.IsDamaged(item);
                var status = new Label(damaged ? "In use, damaged" : "In use");
                status.AddToClassList("gp-badge");
                status.AddToClassList(damaged ? "gp-badge--damaged" : "gp-badge--issued");
                _myList.Add(Row(item, item.Category, status, "gp-row-dot--issued"));
            }
        }

        // Only tags that belong to a tool are listed; a tag nobody set up means nothing here.
        private void ShowNearby()
        {
            var canScan = ScanState.CanScan(_services.Beacons);
            var byBeacon = new Dictionary<string, Equipment>();
            foreach (var item in _items)
            {
                if (!string.IsNullOrEmpty(item.BeaconId)) byBeacon[item.BeaconId] = item;
            }

            var rows = new List<(Equipment Item, string Distance)>();
            if (canScan)
            {
                foreach (var reading in _services.Nearby.Nearest(int.MaxValue))
                {
                    if (!byBeacon.TryGetValue(reading.BeaconId, out var item)) continue;
                    rows.Add((item, BeaconText.Short(reading)));
                    if (rows.Count == NearbyShown) break;
                }
            }

            // Readings arrive several times a second; only redraw when what the user sees changes.
            var shown = $"{ScanState.Describe(_services.Beacons, rows.Count).Text}|" + string.Join("|", rows.Select(r => $"{r.Item.Id}:{r.Item.Name}:{r.Item.Category}:{r.Distance}"));
            if (shown == _shownNearby) return;
            _shownNearby = shown;

            // Checked on every change, because people switch Bluetooth off and on in Settings.
            ScanState.Show(_scanState, _scanHint, _services.Beacons, rows.Count);
            SetVisible(_holdHint, canScan);
            _allowBluetooth.Refresh();

            _nearby.Clear();
            foreach (var row in rows)
            {
                var distance = new Label(row.Distance);
                distance.AddToClassList("gp-badge");
                distance.AddToClassList("gp-badge--available");
                _nearby.Add(Row(row.Item, row.Item.Category, distance, DotClass(row.Item)));
            }
            SetVisible(_nearby, rows.Count > 0);
        }

        private static string DotClass(Equipment item) =>
            EquipmentTabs.IsInUse(item) ? "gp-row-dot--issued" : EquipmentTabs.IsAvailable(item) ? "gp-row-dot--available" : "gp-row-dot--damaged";

        private VisualElement Row(Equipment item, string detail, Label trailing, string dotClass)
        {
            var row = new VisualElement();
            row.AddToClassList("gp-list-row");
            row.AddToClassList("gp-list-row--tappable");
            var dot = new VisualElement();
            dot.AddToClassList("gp-row-dot");
            if (dotClass != null) dot.AddToClassList(dotClass);
            var text = new VisualElement();
            text.AddToClassList("gp-grow");
            text.style.overflow = Overflow.Hidden;
            var name = new Label(item.Name);
            name.AddToClassList("gp-label");
            text.Add(name);
            if (!string.IsNullOrEmpty(detail))
            {
                var sub = new Label(detail);
                sub.AddToClassList("gp-label--muted");
                text.Add(sub);
            }
            row.Add(dot);
            row.Add(text);
            row.Add(trailing);
            var id = item.Id;
            row.RegisterCallback<ClickEvent>(_ => Router.Navigate(ScreenId.EquipmentDetail, id));
            return row;
        }

        // The question takes the button's place; "Stay signed in" puts the button back.
        private void AskToSignOut(bool asking)
        {
            SetVisible(_signOut, !asking);
            SetVisible(_signOutConfirm, asking);
            // The question is taller than the button it replaces, and it is at the foot of the
            // page: bring it into view once it has been laid out, or its buttons sit below the screen.
            if (asking) Root.schedule.Execute(() => _scroll.ScrollTo(_signOutConfirm)).ExecuteLater(50);
        }

        private void SignOut()
        {
            _services.Session.SignOut();
            _services.CurrentUser = null;
            Router.Navigate(ScreenId.Login, clearHistory: true);
        }
    }
}
