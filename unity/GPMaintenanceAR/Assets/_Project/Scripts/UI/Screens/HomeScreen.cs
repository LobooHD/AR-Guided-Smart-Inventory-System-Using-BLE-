using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Domain;
using GP.Core.Push;
using GP.Core.Services;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// Home: a greeting with a round profile button (who is signed in, and Sign out), the
    /// inventory numbers (same rules as the Equipment tabs and the dashboard), the tools you have
    /// out (only when you have some), and the tools nearby. When the phone can't find tools, that
    /// section is one line saying why.
    /// </summary>
    public sealed class HomeScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private Label _greeting, _role, _profileName, _summary, _scanHint;
        private Button _avatar, _signOut;
        private bool _signingOut;
        private VisualElement _profile, _scanState, _nearby, _myEquipment, _myList;
        private readonly Dictionary<StatusTab, Label> _counts = new Dictionary<StatusTab, Label>();
        private IDisposable _watch;
        private IReadOnlyList<Equipment> _items = Array.Empty<Equipment>();
        private string _shownNearby;
        private IVisualElementScheduledItem _scanCheck;

        // Enough to cover one shelf; the full list is in the Equipment tab.
        private const int NearbyShown = 5;

        public HomeScreen(ScreenServices services) => _services = services;

        protected override void Bind()
        {
            _greeting = Q<Label>("greeting");
            _role = Q<Label>("role");
            _profileName = Q<Label>("profile-name");
            _profile = Q<VisualElement>("profile");
            _avatar = Q<Button>("avatar");
            _summary = Q<Label>("summary");
            _scanState = Q<VisualElement>("scan-state");
            _scanHint = Q<Label>("scan-hint");
            _nearby = Q<VisualElement>("nearby");
            _myEquipment = Q<VisualElement>("my-equipment");
            _myList = Q<VisualElement>("my-list");
            foreach (var tab in new[] { StatusTab.All, StatusTab.Active, StatusTab.Idle, StatusTab.Maintenance })
            {
                var label = Q<Label>($"count-{tab.ToString().ToLowerInvariant()}");
                if (label != null) _counts[tab] = label;
            }
            _avatar.focusable = false;
            _avatar.clicked += () => SetVisible(_profile, _profile.ClassListContains("gp-hidden"));
            _signOut = Q<Button>("sign-out");
            _signOut.clicked += SignOut;
            TabBar.Bind(Root, Router, ScreenId.Home);

            // Bluetooth and Location can be switched off and on from the quick settings without the app
            // pausing and without any beacon reading to say so, so the scan line is also checked every
            // second while Home is open (it only redraws when something changed).
            _scanCheck = Root.schedule.Execute(ShowNearby).Every(1000);
            _scanCheck.Pause();
        }

        public override void OnShow(object argument)
        {
            var user = _services.CurrentUser;
            var firstName = FirstName(user?.DisplayName);
            _greeting.text = firstName.Length == 0 ? "Hi" : $"Hi, {firstName}";
            _avatar.text = Initials(user?.DisplayName);
            _profileName.text = user?.DisplayName ?? string.Empty;
            _role.text = user == null ? string.Empty : string.IsNullOrEmpty(user.EmployeeId) ? user.Role.ToString() : $"{user.Role} · {user.EmployeeId}";
            SetVisible(_profile, false);
            _shownNearby = null;
            _services.Nearby.Changed += ShowNearby;
            ShowNearby();
            _scanCheck.Resume();

            ShowError(null);
            SetVisible(_myEquipment, false);
            foreach (var label in _counts.Values) label.text = "–";
            _watch = _services.Equipment.WatchAll(
                items =>
                {
                    ShowError(null);
                    // Same rules as the Equipment tabs and the dashboard (EquipmentTabs).
                    foreach (var pair in _counts) pair.Value.text = (EquipmentTabs.Count(items, pair.Key) ?? 0).ToString();
                    _items = items;
                    ShowMine(user);
                    _shownNearby = null;
                    ShowNearby();
                },
                e =>
                {
                    // Don't leave old numbers up as if they were current.
                    foreach (var label in _counts.Values) label.text = "–";
                    ShowError(FailureText.ForLoad(e, "Couldn't load equipment. Check your connection."));
                });
        }

        public override void OnHide()
        {
            _scanCheck.Pause();
            _services.Nearby.Changed -= ShowNearby;
            _watch?.Dispose();
            _watch = null;
        }

        private void ShowError(string message)
        {
            _summary.text = message ?? string.Empty;
            SetVisible(_summary, !string.IsNullOrEmpty(message));
        }

        // Only shown when the signed-in person actually has tools out.
        private void ShowMine(UserProfile user)
        {
            // Without a signed-in user "mine" would match every tool nobody holds (null == null).
            var mine = user == null ? new List<Equipment>() : _items.Where(i => i.IsIssued && i.HolderUid == user.Uid).OrderBy(i => i.Name).ToList();
            SetVisible(_myEquipment, mine.Count > 0);
            _myList.Clear();
            if (mine.Count == 0) return;
            foreach (var item in mine)
            {
                var status = new Label(EquipmentTabs.IsDamaged(item) ? "In use · damaged" : "In use");
                status.AddToClassList("gp-badge");
                status.AddToClassList(EquipmentTabs.IsDamaged(item) ? "gp-badge--damaged" : "gp-badge--issued");
                _myList.Add(Row(item, item.Category, status, "gp-row-dot--issued"));
            }
        }

        // Only tags that belong to a tool are listed; a tag nobody registered means nothing here.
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
            var shown = $"{ScanState.Describe(_services.Beacons, rows.Count).Text}|" + string.Join("|", rows.Select(r => $"{r.Item.Id}:{r.Item.Name}:{r.Distance}"));
            if (shown == _shownNearby) return;
            _shownNearby = shown;

            // Checked on every change, because people switch Bluetooth off and on in Settings.
            ScanState.Show(_scanState, _scanHint, _services.Beacons, rows.Count);
            if (canScan && rows.Count == 0) _scanHint.text += ". Hold your phone next to a tool to open it.";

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

        private static string FirstName(string displayName)
        {
            var parts = (displayName ?? string.Empty).Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            return parts.Length == 0 ? string.Empty : parts[0];
        }

        // "Employee One" -> "EO"; one name -> its first letter; no name -> "?".
        private static string Initials(string displayName)
        {
            var parts = (displayName ?? string.Empty).Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length == 0) return "?";
            var first = char.ToUpperInvariant(parts[0][0]).ToString();
            return parts.Length == 1 ? first : first + char.ToUpperInvariant(parts[parts.Length - 1][0]);
        }

        // The phone's alert registration goes first, while the account may still delete it (a few
        // seconds at most without signal; then the sign-out goes on anyway).
        private async void SignOut()
        {
            if (_signingOut) return;
            _signingOut = true;
            _signOut.SetEnabled(false);
            _signOut.text = "Signing out…";
            try
            {
                await _services.Push.SigningOutAsync(_services.CurrentUser, PushSession.SignOutWait);
            }
            finally
            {
                _signingOut = false;
                _signOut.SetEnabled(true);
                _signOut.text = "Sign out";
                SetVisible(_profile, false);
                _services.Session.SignOut();
                _services.CurrentUser = null;
                Router.Navigate(ScreenId.Login, clearHistory: true);
            }
        }
    }
}
