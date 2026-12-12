using UnityEngine;
using UnityEngine.UIElements;

namespace GP.App
{
    /// <summary>All UXML layouts in one asset, so the bootstrap object has one slot instead of one per screen.</summary>
    [CreateAssetMenu(menuName = "GP/Screen Layouts", fileName = "ScreenLayouts")]
    public sealed class ScreenLayouts : ScriptableObject
    {
        public VisualTreeAsset login;
        public VisualTreeAsset home;
        public VisualTreeAsset equipmentList;
        public VisualTreeAsset equipmentDetail;
        public VisualTreeAsset tracking;
        public VisualTreeAsset arFinder;
        public VisualTreeAsset equipmentRow;
        public VisualTreeAsset maintenanceCheck;
        public VisualTreeAsset assistant;

        /// <summary>The check alert banner shown over every screen. Optional: without it, alerts that come in while the app is open show nothing.</summary>
        public VisualTreeAsset banner;
    }
}
