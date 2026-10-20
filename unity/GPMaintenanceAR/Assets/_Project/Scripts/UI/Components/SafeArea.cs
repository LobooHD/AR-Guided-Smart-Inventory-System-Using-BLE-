using UnityEngine;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// Keeps every screen inside the phone's safe area (clear of the camera cut-out, the status bar
    /// and the gesture bar) by padding the screen host. Checked twice a second, so rotating the
    /// phone or the system bars changing is picked up too.
    /// </summary>
    public static class SafeArea
    {
        public static void Apply(VisualElement host)
        {
            Rect applied = default;
            Vector2 appliedSize = default;
            host.schedule.Execute(() =>
            {
                var safe = Screen.safeArea;
                var size = new Vector2(Screen.width, Screen.height);
                var width = host.resolvedStyle.width;
                if (safe == applied && size == appliedSize || width <= 0 || size.x <= 0) return;
                applied = safe;
                appliedSize = size;

                // Screen pixels to UI units (the panel may be scaled); safeArea's origin is bottom-left.
                var scale = width / size.x;
                host.style.paddingLeft = safe.xMin * scale;
                host.style.paddingRight = (size.x - safe.xMax) * scale;
                host.style.paddingTop = (size.y - safe.yMax) * scale;
                host.style.paddingBottom = safe.yMin * scale;
            }).Every(500);
        }
    }
}
