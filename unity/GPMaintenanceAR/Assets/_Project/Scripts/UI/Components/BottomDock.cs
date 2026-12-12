using UnityEngine;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// A bar of buttons (.gp-dock) that floats over the bottom of a page's scroll view. Gives the
    /// scroll view's content as much room at its end as the bar covers, measured whenever either
    /// one's size changes (buttons show and hide with the tool's state), so the last card can always
    /// be scrolled clear of the bar. With no button showing, the bar goes see-through and the page
    /// gets its usual end room back.
    /// </summary>
    public sealed class BottomDock
    {
        // --gp-space-sm: air between the last card's own margin and the bar's top line.
        private const float Gap = 18f;
        // --gp-space-lg: .gp-scroll's usual room at the end, used when the bar is empty.
        private const float EmptyRoom = 54f;

        private readonly ScrollView _scroll;
        private readonly VisualElement _dock;

        public BottomDock(ScrollView scroll, VisualElement dock)
        {
            _scroll = scroll;
            _dock = dock;
            if (_scroll == null || _dock == null) return;
            _dock.RegisterCallback<GeometryChangedEvent>(_ => Refresh());
            _scroll.RegisterCallback<GeometryChangedEvent>(_ => Refresh());
        }

        /// <summary>Measures again. Called by itself on size changes; call it after showing or hiding buttons too.</summary>
        public void Refresh()
        {
            if (_scroll == null || _dock == null) return;

            var empty = true;
            foreach (var child in _dock.Children())
            {
                if (child.resolvedStyle.display == DisplayStyle.None || child.ClassListContains("gp-hidden")) continue;
                if (child.layout.height > 0.5f)
                {
                    empty = false;
                    break;
                }
            }
            _dock.EnableInClassList("gp-dock--empty", empty);

            var room = EmptyRoom;
            if (!empty && _dock.resolvedStyle.display != DisplayStyle.None)
            {
                var covered = _scroll.worldBound.yMax - _dock.worldBound.yMin;
                if (!float.IsNaN(covered)) room = Mathf.Max(0f, covered) + Gap;
            }

            var content = _scroll.contentContainer;
            if (Mathf.Abs(content.resolvedStyle.paddingBottom - room) > 0.5f) content.style.paddingBottom = room;
        }
    }
}
