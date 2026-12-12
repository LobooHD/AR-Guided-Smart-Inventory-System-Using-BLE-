using UnityEngine;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// Keeps every screen inside the phone's safe area (clear of the camera cut-out, the status bar
    /// and the gesture bar) by padding the screen host. Checked when the host's layout changes and
    /// twice a second, so rotating the phone or the system bars changing is picked up too. The
    /// padding is painted in the app's background colour, so no strip of another colour shows
    /// above or below the screens; only the camera view turns that off, to show the camera.
    /// </summary>
    public static class SafeArea
    {
        // The theme's --gp-color-bg (#09090A).
        private static readonly Color Background = new Color(9f / 255f, 9f / 255f, 10f / 255f, 1f);

        public static void Apply(VisualElement host)
        {
            Rect applied = default;
            Vector2 appliedSize = default;

            void Check()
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
            }

            Paint(host, true);
            host.RegisterCallback<GeometryChangedEvent>(_ => Check());
            host.schedule.Execute(Check).Every(500);
        }

        /// <summary>Paints the safe-area padding in the background colour, or leaves it clear (the camera view).</summary>
        public static void Paint(VisualElement host, bool painted) =>
            host.style.backgroundColor = painted ? Background : Color.clear;
    }
}
