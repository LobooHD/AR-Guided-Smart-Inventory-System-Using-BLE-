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
        private IDisposable _watch;

        public HomeScreen(ScreenServices services) => _services = services;

        protected override void Bind()
        {
            _greeting = Q<Label>("greeting");
            _role = Q<Label>("role");
            _summary = Q<Label>("summary");
            Q<Button>("sign-out").clicked += SignOut;
            TabBar.Bind(Root, Router, ScreenId.Home);
        }

        public override void OnShow(object argument)
        {
            var user = _services.CurrentUser;
            _greeting.text = $"Hello, {user?.DisplayName}";
            _role.text = user == null ? string.Empty : $"{user.Role} · {user.EmployeeId}";

            _watch = _services.Equipment.WatchAll(
                items =>
                {
                    var issued = items.Count(i => i.Status == EquipmentStatus.Issued);
                    var mine = items.Count(i => i.HolderUid == user?.Uid);
                    _summary.text = $"{items.Count} tools · {issued} in use · {mine} with you";
                },
                _ => _summary.text = "Couldn't load equipment.");
        }

        public override void OnHide()
        {
            _watch?.Dispose();
            _watch = null;
        }

        private void SignOut()
        {
            _services.Session.SignOut();
            _services.CurrentUser = null;
            Router.Navigate(ScreenId.Login, clearHistory: true);
        }
    }
}
