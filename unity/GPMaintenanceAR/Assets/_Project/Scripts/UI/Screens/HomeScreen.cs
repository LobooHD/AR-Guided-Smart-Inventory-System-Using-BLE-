using System;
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
        private IDisposable _watch;

        public HomeScreen(ScreenServices services) => _services = services;

        protected override void Bind()
        {
            _greeting = Q<Label>("greeting");
            _role = Q<Label>("role");
            _summary = Q<Label>("summary");
            _scanHint = Q<Label>("scan-hint");
            Q<Button>("sign-out").clicked += SignOut;
            TabBar.Bind(Root, Router, ScreenId.Home);
        }

        public override void OnShow(object argument)
        {
            var user = _services.CurrentUser;
            _greeting.text = user == null ? "Hello" : $"Hello, {user.DisplayName}";
            _role.text = user == null ? string.Empty : $"{user.Role} · {user.EmployeeId}";
            // Checked every time Home opens, because people switch NFC off and on in Settings.
            _scanHint.text = ScanHint();

            _summary.text = "Loading...";
            _watch = _services.Equipment.WatchAll(
                items =>
                {
                    var issued = items.Count(i => i.Status == EquipmentStatus.Issued);
                    var damaged = items.Count(i => i.Condition == EquipmentCondition.Damaged);
                    // Without a signed-in user "mine" would count every tool nobody holds (null == null).
                    var mine = user == null ? 0 : items.Count(i => i.HolderUid == user.Uid);
                    _summary.text = $"{items.Count} tools · {issued} in use · {damaged} damaged · {mine} with you";
                },
                _ => _summary.text = "Couldn't load equipment. Check your connection.");
        }

        public override void OnHide()
        {
            _watch?.Dispose();
            _watch = null;
        }

        private string ScanHint()
        {
            var reader = _services.TagReader;
            if (reader == null || !reader.IsSupported) return "This device can't read tags. Find tools in the Equipment tab.";
            if (!reader.IsEnabled) return "NFC is off. Turn it on in the phone's Settings to scan tools.";
            return "Hold the back of the phone against the tool's tag.";
        }

        private void SignOut()
        {
            _services.Session.SignOut();
            _services.CurrentUser = null;
            Router.Navigate(ScreenId.Login, clearHistory: true);
        }
    }
}
