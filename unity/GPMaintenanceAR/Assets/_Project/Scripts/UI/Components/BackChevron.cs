using UnityEngine;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// The small "&lt;" in front of a Back button (.gp-back), drawn rather than typed, so it never
    /// depends on the font having the character. Fills the room the button leaves on its left.
    /// </summary>
    public sealed class BackChevron : VisualElement
    {
        // Theme.uss --gp-color-text; Painter2D can't read USS variables.
        private static readonly Color Ink = new Color32(0xF4, 0xF4, 0xF5, 0xFF);

        public BackChevron()
        {
            pickingMode = PickingMode.Ignore;
            AddToClassList("gp-back-chevron");
            generateVisualContent += Draw;
            RegisterCallback<GeometryChangedEvent>(_ => MarkDirtyRepaint());
        }

        /// <summary>Puts a chevron in <paramref name="button"/> (a .gp-back button). Safe to pass null.</summary>
        public static void AddTo(Button button)
        {
            if (button == null || button.Q<BackChevron>() != null) return;
            button.Add(new BackChevron());
        }

        private void Draw(MeshGenerationContext context)
        {
            var rect = contentRect;
            if (rect.width <= 0f || rect.height <= 0f) return;
            var painter = context.painter2D;
            var c = rect.center;
            // About the height of a capital letter at --gp-font-md.
            var half = Mathf.Min(rect.height * 0.5f, 16f);
            var reach = half * 0.6f;

            painter.strokeColor = Ink;
            painter.lineWidth = 6f;
            painter.lineCap = LineCap.Round;
            painter.lineJoin = LineJoin.Round;
            painter.BeginPath();
            painter.MoveTo(new Vector2(c.x + reach * 0.5f, c.y - half));
            painter.LineTo(new Vector2(c.x - reach * 0.5f, c.y));
            painter.LineTo(new Vector2(c.x + reach * 0.5f, c.y + half));
            painter.Stroke();
        }
    }
}
