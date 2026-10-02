using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Domain;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// The "All equipment" tab. Issued and available tools share one list; the chips only
    /// narrow what is shown, they never hide a tool by default.
    /// </summary>
    public sealed class EquipmentListScreen : ScreenController
    {
        private enum Filter { All, Available, Issued }

        private readonly ScreenServices _services;
        private readonly VisualTreeAsset _rowLayout;
        private EquipmentListBinder _binder;
        private TextField _search;
        private Label _empty;
        private readonly Dictionary<Filter, Button> _chips = new Dictionary<Filter, Button>();
        private Filter _filter = Filter.All;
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
            _search.RegisterValueChangedCallback(_ => Refresh());

            _chips[Filter.All] = Q<Button>("filter-all");
            _chips[Filter.Available] = Q<Button>("filter-available");
            _chips[Filter.Issued] = Q<Button>("filter-issued");
            foreach (var pair in _chips)
            {
                var filter = pair.Key;
                pair.Value.clicked += () => SetFilter(filter);
            }

            TabBar.Bind(Root, Router, ScreenId.EquipmentList);
        }

        public override void OnShow(object argument)
        {
            _loaded = false;
            ShowMessage("Loading...");
            _watch = _services.Equipment.WatchAll(items =>
            {
                _all = items;
                _loaded = true;
                Refresh();
            }, _ =>
            {
                // The label is hidden while the list has rows, so show it, or the error is invisible.
                _binder.Show(Array.Empty<Equipment>());
                ShowMessage("Couldn't load equipment. Check your connection.");
            });
        }

        public override void OnHide()
        {
            _watch?.Dispose();
            _watch = null;
        }

        private void SetFilter(Filter filter)
        {
            _filter = filter;
            foreach (var pair in _chips) pair.Value.EnableInClassList("gp-chip--selected", pair.Key == filter);
            Refresh();
        }

        private void Refresh()
        {
            if (!_loaded) return;
            var term = _search.value ?? string.Empty;
            var shown = _all.Where(MatchesFilter).Where(e => EquipmentSearch.Matches(e, term)).ToList();

            _binder.Show(shown);
            if (shown.Count > 0) ShowMessage(null);
            else ShowMessage(_all.Count == 0 ? "No tools in the inventory yet." : "No equipment matches.");
        }

        private void ShowMessage(string message)
        {
            _empty.text = message ?? string.Empty;
            SetVisible(_empty, !string.IsNullOrEmpty(message));
        }

        private bool MatchesFilter(Equipment item) => _filter switch
        {
            Filter.Available => item.Status == EquipmentStatus.Available,
            Filter.Issued => item.Status == EquipmentStatus.Issued,
            _ => true,
        };
    }
}
