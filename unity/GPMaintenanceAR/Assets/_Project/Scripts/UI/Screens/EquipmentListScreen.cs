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
    /// The Equipment tab. Five status tabs with live counts (All, Active, Idle, Maintenance,
    /// Offline), the same rules as the dashboard (EquipmentTabs). All is the default and hides nothing.
    /// </summary>
    public sealed class EquipmentListScreen : ScreenController
    {
        private static readonly Dictionary<StatusTab, string> Help = new Dictionary<StatusTab, string>
        {
            [StatusTab.All] = "Every tool, whatever its state.",
            [StatusTab.Active] = "Tools someone has borrowed right now.",
            [StatusTab.Idle] = "In storage and working: ready to borrow.",
            [StatusTab.Maintenance] = "Reported damaged. Can't be borrowed until repaired.",
            [StatusTab.Offline] = "Tools whose beacon was last reported offline.",
        };

        private readonly ScreenServices _services;
        private readonly VisualTreeAsset _rowLayout;
        private EquipmentListBinder _binder;
        private TextField _search;
        private Label _empty, _help;
        private readonly Dictionary<StatusTab, Button> _chips = new Dictionary<StatusTab, Button>();
        private StatusTab _tab = StatusTab.All;
        private IReadOnlyList<Equipment> _all = Array.Empty<Equipment>();
        private bool _loaded;
        private IDisposable _watch;

        public EquipmentListScreen(ScreenServices services, VisualTreeAsset rowLayout)
        {
            _services = services;
            _rowLayout = rowLayout;
        }

        protected override void Bind()
        {
            _binder = new EquipmentListBinder(Q<ListView>("list"), _rowLayout,
                item => Router.Navigate(ScreenId.EquipmentDetail, item.Id));
            _search = Q<TextField>("search");
            _empty = Q<Label>("empty");
            _help = Q<Label>("tab-help");
            _search.RegisterValueChangedCallback(_ => Refresh());

            foreach (var tab in EquipmentTabs.Order)
            {
                var chip = Q<Button>($"filter-{tab.ToString().ToLowerInvariant()}");
                if (chip == null) continue;
                _chips[tab] = chip;
                chip.clicked += () => SetTab(tab);
            }

            TabBar.Bind(Root, Router, ScreenId.EquipmentList);
        }

        public override void OnShow(object argument)
        {
            _loaded = false;
            ShowMessage("Loading...");
            UpdateChips();
            _watch = _services.Equipment.WatchAll(items =>
            {
                _all = items;
                _loaded = true;
                Refresh();
            }, e =>
            {
                // The label is hidden while the list has rows, so show it, or the error is invisible.
                _binder.Show(Array.Empty<Equipment>());
                ShowMessage(FailureText.ForLoad(e, "Couldn't load equipment. Check your connection."));
            });
        }

        public override void OnHide()
        {
            _watch?.Dispose();
            _watch = null;
        }

        private void SetTab(StatusTab tab)
        {
            _tab = tab;
            Refresh();
        }

        private void UpdateChips()
        {
            foreach (var pair in _chips)
            {
                pair.Value.EnableInClassList("gp-chip--selected", pair.Key == _tab);
                pair.Value.text = _loaded ? EquipmentTabs.LabelWithCount(_all, pair.Key) : EquipmentTabs.Label(pair.Key);
            }
            _help.text = Help[_tab];
        }

        private void Refresh()
        {
            UpdateChips();
            if (!_loaded) return;
            var term = _search.value ?? string.Empty;
            var shown = _all.Where(e => EquipmentTabs.InTab(e, _tab)).Where(e => EquipmentSearch.Matches(e, term)).ToList();

            _binder.Show(shown);
            if (shown.Count > 0) ShowMessage(null);
            else if (_tab == StatusTab.Offline) ShowMessage("The app finds beacons on the spot and doesn't record sightings, so it can't say a beacon is offline.");
            else ShowMessage(_all.Count == 0 ? "No tools in the inventory yet." : "No equipment matches.");
        }

        private void ShowMessage(string message)
        {
            _empty.text = message ?? string.Empty;
            SetVisible(_empty, !string.IsNullOrEmpty(message));
        }
    }
}
