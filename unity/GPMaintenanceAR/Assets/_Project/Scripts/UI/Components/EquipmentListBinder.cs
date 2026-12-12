using System;
using System.Collections.Generic;
using GP.Core.Domain;
using UnityEngine;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// Fills a ListView with equipment rows. Shared by the Equipment tab and the Tracking picker,
    /// so both lists look and behave the same. ListView recycles rows, so a long list stays fast.
    /// The Tracking picker passes <paramref name="customStatus"/> to show each tool's live beacon
    /// signal on the right instead of its borrowing status.
    /// </summary>
    public sealed class EquipmentListBinder
    {
        private readonly ListView _list;
        private readonly List<Equipment> _items = new List<Equipment>();
        private readonly Action<Label, Equipment> _customStatus;

        public EquipmentListBinder(ListView list, VisualTreeAsset rowLayout, Action<Equipment> onPicked,
            Action<Label, Equipment> customStatus = null)
        {
            _list = list;
            _customStatus = customStatus;
            _list.itemsSource = _items;
            // No ListView selection: on a touch screen it selects a row as soon as the finger goes
            // down, so starting to scroll the list opened whatever tool was under the finger.
            _list.selectionType = SelectionType.None;
            _list.horizontalScrollingEnabled = false;
            var scroller = _list.Q<ScrollView>();
            if (scroller != null)
            {
                scroller.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
                // Touch only: a scroll bar is just clutter next to the rows.
                scroller.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            }
            _list.makeItem = () => MakeRow(rowLayout, onPicked);
            _list.bindItem = (row, index) =>
            {
                row.userData = _items[index];
                BindRow(row, _items[index]);
            };
        }

        // A tap opens the tool; a drag (the start of a scroll) doesn't. The finger may wobble a little.
        private const float TapSlop = 24f;

        private static VisualElement MakeRow(VisualTreeAsset rowLayout, Action<Equipment> onPicked)
        {
            var row = rowLayout.Instantiate();
            var down = Vector2.zero;
            var pressed = false;
            row.RegisterCallback<PointerDownEvent>(e =>
            {
                down = e.position;
                pressed = true;
            }, TrickleDown.TrickleDown);
            row.RegisterCallback<PointerMoveEvent>(e =>
            {
                if (pressed && ((Vector2)e.position - down).sqrMagnitude > TapSlop * TapSlop) pressed = false;
            }, TrickleDown.TrickleDown);
            row.RegisterCallback<PointerCancelEvent>(_ => pressed = false);
            row.RegisterCallback<PointerUpEvent>(e =>
            {
                var wasTap = pressed && ((Vector2)e.position - down).sqrMagnitude <= TapSlop * TapSlop;
                pressed = false;
                if (wasTap && row.userData is Equipment item) onPicked(item);
            }, TrickleDown.TrickleDown);
            return row;
        }

        public void Show(IEnumerable<Equipment> items)
        {
            _items.Clear();
            _items.AddRange(items);
            _list.RefreshItems();
        }

        /// <summary>Redraws the visible rows (for live beacon readings) without changing the list.</summary>
        public void Refresh() => _list.RefreshItems();

        private void BindRow(VisualElement row, Equipment item)
        {
            row.Q<Label>("name").text = item.Name;
            var where = item.IsIssued && !string.IsNullOrEmpty(item.HolderName) ? $"with {item.HolderName}" : item.Category;
            row.Q<Label>("detail").text = where ?? string.Empty;

            // The dot always shows where the tool is, by the same rules as the status tabs.
            var dot = row.Q<VisualElement>("dot");
            if (dot != null)
            {
                var inUse = EquipmentTabs.IsInUse(item);
                var available = EquipmentTabs.IsAvailable(item);
                dot.EnableInClassList("gp-row-dot--issued", inUse);
                dot.EnableInClassList("gp-row-dot--available", available);
                dot.EnableInClassList("gp-row-dot--damaged", !inUse && !available);
            }

            var status = row.Q<Label>("status");
            var condition = row.Q<Label>("condition");
            if (_customStatus != null)
            {
                _customStatus(status, item);
                Badges.Clear(condition);
                return;
            }

            Badges.SetPrimary(status, item);
            // A second line only when a borrowed tool is also damaged; otherwise the first says it all.
            var damagedWhileOut = item.IsIssued && EquipmentTabs.IsDamaged(item);
            if (damagedWhileOut) Badges.SetCondition(condition, item.Condition);
            else Badges.Clear(condition);
        }
    }
}
