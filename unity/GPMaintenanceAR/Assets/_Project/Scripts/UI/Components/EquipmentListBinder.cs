using System;
using System.Collections.Generic;
using GP.Core.Domain;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// Fills a ListView with equipment rows. Shared by the Equipment tab and the Tracking picker,
    /// so both lists look and behave the same. ListView recycles rows, so a long list stays fast.
    /// </summary>
    public sealed class EquipmentListBinder
    {
        private readonly ListView _list;
        private readonly List<Equipment> _items = new List<Equipment>();

        public EquipmentListBinder(ListView list, VisualTreeAsset rowLayout, Action<Equipment> onPicked)
        {
            _list = list;
            _list.itemsSource = _items;
            _list.makeItem = rowLayout.Instantiate;
            _list.bindItem = (row, index) => BindRow(row, _items[index]);
            _list.selectionChanged += selected =>
            {
                foreach (var item in selected)
                {
                    onPicked((Equipment)item);
                    break;
                }
                _list.ClearSelection();
            };
        }

        public void Show(IEnumerable<Equipment> items)
        {
            _items.Clear();
            _items.AddRange(items);
            _list.RefreshItems();
        }

        private static void BindRow(VisualElement row, Equipment item)
        {
            row.Q<Label>("name").text = item.Name;
            row.Q<Label>("detail").text = item.IsIssued && !string.IsNullOrEmpty(item.HolderName)
                ? $"{item.Category} · with {item.HolderName}"
                : item.Category;
            Badges.SetStatus(row.Q<Label>("status"), item.Status);
            Badges.SetCondition(row.Q<Label>("condition"), item.Condition);
        }
    }
}
