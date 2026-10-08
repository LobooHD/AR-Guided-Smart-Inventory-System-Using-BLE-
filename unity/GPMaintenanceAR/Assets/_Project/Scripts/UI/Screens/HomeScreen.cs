using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Domain;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    public sealed class HomeScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private Label _greeting;
        private Label _role;
        private Label _summary;
        private Label _scanHint;
        private VisualElement _nearby;
        private IDisposable _watch;
        private IReadOnlyList<Equipment> _items = Array.Empty<Equipment>();
        private string _shownNearby;

        // Enough to cover one shelf; the full list is in the Equipment tab.
        private const int NearbyShown = 5;

        public HomeScreen(ScreenServices services) => _services = services;

        protected override void Bind()
        {
            _greeting = Q<Label>("greeting");
            _role = Q<Label>("role");
            _summary = Q<Label>("summary");
            _scanHint = Q<Label>("scan-hint");
            _nearby = Q<VisualElement>("nearby");
            Q<Button>("sign-out").clicked += SignOut;
            TabBar.Bind(Root, Router, ScreenId.Home);
        }

        public override void OnShow(object argument)
        {
            var user = _services.CurrentUser;
            _greeting.text = user == null ? "Hello" : $"Hello, {user.DisplayName}";
            _role.text = user == null ? string.Empty : $"{user.Role} · {user.EmployeeId}";
            // Checked every time Home opens, because people switch Bluetooth off and on in Settings.
            _scanHint.text = ScanHint();
            _shownNearby = null;
            _services.Nearby.Changed += ShowNearby;

            _summary.text = "Loading...";
            _watch = _services.Equipment.WatchAll(
                items =>
                {
                    var issued = items.Count(i => i.Status == EquipmentStatus.Issued);
                    var damaged = items.Count(i => i.Condition == EquipmentCondition.Damaged);
                    // Without a signed-in user "mine" would count every tool nobody holds (null == null).
                    var mine = user == null ? 0 : items.Count(i => i.HolderUid == user.Uid);
                    _summary.text = $"{items.Count} tools · {issued} in use · {damaged} damaged · {mine} with you";
                    _items = items;
                    ShowNearby();
                },
                _ => _summary.text = "Couldn't load equipment. Check your connection.");
        }

        public override void OnHide()
        {
            _services.Nearby.Changed -= ShowNearby;
            _watch?.Dispose();
            _watch = null;
        }

        private string ScanHint()
        {
            var beacons = _services.Beacons;
            if (beacons == null || !beacons.IsSupported) return "This device has no Bluetooth LE. Find tools in the Equipment tab.";
            if (!beacons.IsEnabled) return "Bluetooth is off. Turn it on in the phone's Settings to find tools near you.";
            if (!beacons.HasPermission) return "Allow Bluetooth and location for GP in the phone's Settings to find tools near you.";
            return "Hold your phone next to a tool to open it.";
        }

        // Only beacons that belong to a tool are listed; a beacon nobody registered means nothing here.
        private void ShowNearby()
        {
            var byBeacon = new Dictionary<string, Equipment>();
            foreach (var item in _items)
            {
                if (!string.IsNullOrEmpty(item.BeaconId)) byBeacon[item.BeaconId] = item;
            }

            var rows = new List<(Equipment Item, string Distance)>();
            foreach (var reading in _services.Nearby.Nearest(int.MaxValue))
            {
                if (!byBeacon.TryGetValue(reading.BeaconId, out var item)) continue;
                rows.Add((item, BeaconText.Short(reading)));
                if (rows.Count == NearbyShown) break;
            }

            // Readings arrive several times a second; only redraw when what the user sees changes.
            var shown = string.Join("|", rows.Select(r => $"{r.Item.Id}:{r.Item.Name}:{r.Distance}"));
            if (shown == _shownNearby) return;
            _shownNearby = shown;

            _nearby.Clear();
            foreach (var row in rows) _nearby.Add(Row(row.Item, row.Distance));
            if (_nearby.childCount == 0)
            {
                _nearby.Add(new Label("No tools picked up nearby yet.") { name = "nearby-empty" });
                _nearby[0].AddToClassList("gp-label--muted");
            }
        }

        private VisualElement Row(Equipment item, string distanceText)
        {
            var row = new VisualElement();
            row.AddToClassList("gp-list-row");
            var name = new Label(item.Name);
            name.AddToClassList("gp-label");
            name.AddToClassList("gp-grow");
            var distance = new Label(distanceText);
            distance.AddToClassList("gp-label--muted");
            row.Add(name);
            row.Add(distance);
            var id = item.Id;
            row.RegisterCallback<ClickEvent>(_ => Router.Navigate(ScreenId.EquipmentDetail, id));
            return row;
        }

        private void SignOut()
        {
            _services.Session.SignOut();
            _services.CurrentUser = null;
            Router.Navigate(ScreenId.Login, clearHistory: true);
        }
    }
}
