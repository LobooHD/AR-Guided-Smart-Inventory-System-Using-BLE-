using UnityEngine;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// Three small dots ("⋯") in a button that opens more actions, drawn rather than typed, so they
    /// never depend on the font having the character. Fills the button; the dots sit in its middle.
    /// </summary>
    public sealed class MoreDots : VisualElement
    {
        // Theme.uss --gp-color-text-muted; Painter2D can't read USS variables.
        private static readonly Color Ink = new Color32(0xA3, 0xA5, 0xAA, 0xFF);

        // In reference px (3 px = 1 dp): dots of about 2.7 dp, 6 dp apart.
        private const float Radius = 8f;
        private const float Gap = 18f;

        public MoreDots()
        {
            pickingMode = PickingMode.Ignore;
            AddToClassList("gp-more-dots");
            generateVisualContent += Draw;
            RegisterCallback<GeometryChangedEvent>(_ => MarkDirtyRepaint());
        }

        /// <summary>Puts three dots in <paramref name="button"/>. Safe to pass null.</summary>
        public static void AddTo(Button button)
        {
            if (button == null || button.Q<MoreDots>() != null) return;
            button.Add(new MoreDots());
        }

        private void Draw(MeshGenerationContext context)
        {
            var rect = contentRect;
            if (rect.width <= 0f || rect.height <= 0f) return;
            var painter = context.painter2D;
            var c = rect.center;
            painter.fillColor = Ink;
            for (var i = -1; i <= 1; i++)
            {
                painter.BeginPath();
                painter.Arc(new Vector2(c.x + i * (2f * Radius + Gap), c.y), Radius, 0f, 360f);
                painter.Fill();
            }
        }
    }
}
