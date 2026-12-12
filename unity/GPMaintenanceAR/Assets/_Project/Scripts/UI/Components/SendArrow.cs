using UnityEngine;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// The up arrow on the chat's round send button, drawn rather than typed, so it never depends on
    /// the font having an arrow. Dark on lime while a question can be sent, grey while it can't.
    /// </summary>
    public sealed class SendArrow : VisualElement
    {
        // Theme.uss colours; Painter2D can't read USS variables.
        private static readonly Color Ink = new Color32(0x14, 0x16, 0x08, 0xFF);
        private static readonly Color Muted = new Color32(0xA3, 0xA5, 0xAA, 0xFF);

        private bool _active;

        public SendArrow()
        {
            pickingMode = PickingMode.Ignore;
            style.position = Position.Absolute;
            style.left = 0;
            style.top = 0;
            style.right = 0;
            style.bottom = 0;
            generateVisualContent += Draw;
            RegisterCallback<GeometryChangedEvent>(_ => MarkDirtyRepaint());
        }

        /// <summary>True while the button can be pressed.</summary>
        public bool Active
        {
            get => _active;
            set
            {
                if (_active == value) return;
                _active = value;
                MarkDirtyRepaint();
            }
        }

        private void Draw(MeshGenerationContext context)
        {
            var rect = contentRect;
            if (rect.width <= 0f || rect.height <= 0f) return;
            var painter = context.painter2D;
            var c = rect.center;
            var half = Mathf.Min(rect.width, rect.height) * 0.22f;

            painter.strokeColor = _active ? Ink : Muted;
            painter.lineWidth = 10f;
            painter.lineCap = LineCap.Round;
            painter.lineJoin = LineJoin.Round;

            painter.BeginPath();
            painter.MoveTo(new Vector2(c.x, c.y + half));
            painter.LineTo(new Vector2(c.x, c.y - half));
            painter.Stroke();

            painter.BeginPath();
            painter.MoveTo(new Vector2(c.x - half * 0.8f, c.y - half * 0.15f));
            painter.LineTo(new Vector2(c.x, c.y - half));
            painter.LineTo(new Vector2(c.x + half * 0.8f, c.y - half * 0.15f));
            painter.Stroke();
        }
    }
}
