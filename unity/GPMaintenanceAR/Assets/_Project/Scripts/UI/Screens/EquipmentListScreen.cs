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
    /// The Tools tab. Every tool in one list, a search box, and four groups with live counts (All,
    /// In use, Available, Damaged), by the same rules as the dashboard (EquipmentTabs). All is the
    /// default and hides nothing. An empty list always says why and offers the way out: show
    /// everything again, or try again when the list couldn't be loaded.
    /// </summary>
    public sealed class EquipmentListScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private readonly VisualTreeAsset _rowLayout;
        private EquipmentListBinder _binder;
        private TextField _search;
        private Label _empty;
        private Button _emptyAction;
        private Action _onEmptyAction;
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
            _emptyAction = Q<Button>("empty-action");
            _emptyAction.clicked += () => _onEmptyAction?.Invoke();
            // It can quote what was typed in the search box, which is text and never formatting.
            _empty.enableRichText = false;
            _search.RegisterValueChangedCallback(_ => Refresh());

            // The phone has no tab for Offline: nothing records it, so that group could only ever be empty.
            foreach (var tab in EquipmentTabs.Order)
            {
                var chip = Q<Button>($"filter-{tab.ToString().ToLowerInvariant()}");
                if (chip == null) continue;
                _chips[tab] = chip;
                chip.clicked += () => SetTab(tab);
            }

            TabBar.Bind(Root, Router, ScreenId.EquipmentList);
        }

        /// <summary>Home's number tiles open the list on their group by passing its <see cref="StatusTab"/>.</summary>
        public override void OnShow(object argument)
        {
            if (argument is StatusTab tab && _chips.ContainsKey(tab))
            {
                _tab = tab;
                // "In use" from Home means all of them, not the ones matching a search left behind.
                _search.SetValueWithoutNotify(string.Empty);
            }
            Subscribe();
        }

        public override void OnHide()
        {
            _watch?.Dispose();
            _watch = null;
        }

        // Also what "Try again" does: a list the server stopped sending never starts again by itself.
        private void Subscribe()
        {
            _watch?.Dispose();
            _loaded = false;
            ShowMessage("Loading tools…");
            UpdateChips();
            _watch = _services.Equipment.WatchAll(items =>
            {
                _all = items;
                _loaded = true;
                Refresh();
            }, e =>
            {
                // The label is hidden while the list has rows, so empty the list, or the message is invisible.
                _loaded = false;
                _binder.Show(Array.Empty<Equipment>());
                UpdateChips();
                ShowMessage(FailureText.ForLoad(e, ToolText.ListFailed), "Try again", Subscribe);
            });
        }

        private void SetTab(StatusTab tab)
        {
            _tab = tab;
            Refresh();
        }

        private void ShowEverything()
        {
            _search.SetValueWithoutNotify(string.Empty);
            SetTab(StatusTab.All);
        }

        private void UpdateChips()
        {
            foreach (var pair in _chips)
            {
                pair.Value.EnableInClassList("gp-chip--selected", pair.Key == _tab);
                pair.Value.text = _loaded ? EquipmentTabs.LabelWithCount(_all, pair.Key) : EquipmentTabs.Label(pair.Key);
            }
        }

        private void Refresh()
        {
            UpdateChips();
            if (!_loaded) return;
            var term = (_search.value ?? string.Empty).Trim();
            var shown = _all.Where(e => EquipmentTabs.InTab(e, _tab)).Where(e => EquipmentSearch.Matches(e, term)).ToList();

            _binder.Show(shown);
            if (shown.Count > 0) ShowMessage(null);
            else if (_all.Count == 0) ShowMessage("There are no tools yet. Ask your admin to add some.");
            else ShowMessage(WhyEmpty(term), "Show all tools", ShowEverything);
        }

        // Searching inside "Damaged" and finding nothing looks like the tool doesn't exist, so the
        // line names both the words and the group that hid it.
        private string WhyEmpty(string term)
        {
            if (term.Length == 0) return $"No tools are {EquipmentTabs.Label(_tab).ToLowerInvariant()} right now.";
            return _tab == StatusTab.All ? $"No tool matches \"{term}\"." : $"No tool in this group matches \"{term}\".";
        }

        private void ShowMessage(string message, string actionText = null, Action action = null)
        {
            _empty.text = message ?? string.Empty;
            SetVisible(_empty, !string.IsNullOrEmpty(message));
            _onEmptyAction = action;
            if (actionText != null) _emptyAction.text = actionText;
            SetVisible(_emptyAction, action != null);
        }
    }
}
