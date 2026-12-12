using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>Wires the shared bottom tab bar (TabBar.uxml) inside a screen.</summary>
    public static class TabBar
    {
        public static void Bind(VisualElement screenRoot, ScreenRouter router, ScreenId active)
        {
            Hook(screenRoot, "tab-home", ScreenId.Home, router, active);
            Hook(screenRoot, "tab-equipment", ScreenId.EquipmentList, router, active);
            Hook(screenRoot, "tab-tracking", ScreenId.Tracking, router, active);
            Hook(screenRoot, "tab-assistant", ScreenId.Assistant, router, active);
        }

        private static void Hook(VisualElement root, string name, ScreenId target, ScreenRouter router, ScreenId active)
        {
            var button = root.Q<Button>(name);
            if (button == null) return;

            button.EnableInClassList("gp-tab--active", target == active);
            if (target != active) button.clicked += () => router.Navigate(target, clearHistory: true);
        }
    }
}
