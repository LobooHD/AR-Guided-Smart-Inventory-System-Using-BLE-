using System;
using System.Collections.Generic;
using GP.Core.Domain;
using UnityEngine;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// A room from above, as seen from its doorway (the door wall at the bottom), the way the
    /// dashboard's Tracking page and the service's setup page draw it: the room's box with a
    /// one-metre grid, the receivers, and the tool as a dot whose halo grows as the receivers get
    /// less sure. A position that has gone stale is drawn grey. The person holding the phone is a
    /// second, white dot when the receivers place the phone too.
    /// </summary>
    public sealed class RoomPlanView : VisualElement
    {
        private const float Pad = 40f;
        // Short enough that the beacon signal card below stays on screen with a deep room.
        private const float MaxHeight = 520f;

        // Theme.uss colours; Painter2D can't read USS variables.
        private static readonly Color Floor = new Color32(0x11, 0x12, 0x14, 0xFF);
        private static readonly Color Wall = new Color32(0x34, 0x36, 0x3B, 0xFF);
        private static readonly Color Grid = new Color32(0x26, 0x28, 0x2C, 0xFF);
        private static readonly Color Receiver = new Color32(0xA3, 0xA5, 0xAA, 0xFF);
        private static readonly Color Dot = new Color32(0xD6, 0xF3, 0x6A, 0xFF);
        private static readonly Color StaleDot = new Color32(0x6B, 0x6D, 0x72, 0xFF);
        private static readonly Color You = new Color32(0xFF, 0xFF, 0xFF, 0xFF);

        private readonly List<Label> _receiverLabels = new List<Label>();
        private readonly Label _door, _youLabel;
        private RoomPlan _room;
        private ToolPosition _position, _you;
        private bool _stale, _youStale;
        private float _scale, _left;

        public RoomPlanView()
        {
            AddToClassList("gp-room-plan");
            // The plan knows the door wall, not where on it the door is.
            _door = Tag("Door wall");
            _youLabel = Tag("You");
            _youLabel.style.display = DisplayStyle.None;
            generateVisualContent += Draw;
            RegisterCallback<GeometryChangedEvent>(_ =>
            {
                Relayout();
                MarkDirtyRepaint();
            });
        }

        /// <summary>
        /// Draws <paramref name="room"/>, with the tool's dot when it was placed in this room, and
        /// the person's when the receivers place the phone too.
        /// </summary>
        public void Show(RoomPlan room, ToolPosition position, bool stale, ToolPosition you = null, bool youStale = false)
        {
            if (!ReferenceEquals(room, _room))
            {
                foreach (var label in _receiverLabels) label.RemoveFromHierarchy();
                _receiverLabels.Clear();
                if (room != null)
                    foreach (var r in room.Receivers) _receiverLabels.Add(Tag(r.Id));
            }
            _room = room;
            _position = position != null && room != null && position.RoomId == room.Id ? position : null;
            _stale = stale;
            _you = you != null && room != null && you.RoomId == room.Id ? you : null;
            _youStale = youStale;
            Relayout();
            MarkDirtyRepaint();
        }

        private Label Tag(string text)
        {
            var label = new Label(text);
            label.AddToClassList("gp-room-plan-label");
            label.pickingMode = PickingMode.Ignore;
            Add(label);
            return label;
        }

        // The drawing keeps the room's proportions: as wide as the card allows, unless that makes a
        // deep room taller than the screen can show next to the rest of the finder.
        private void Relayout()
        {
            var width = contentRect.width;
            if (_room == null || float.IsNaN(width) || width <= Pad * 2) return;
            _scale = Math.Min((width - Pad * 2) / _room.Width, (MaxHeight - Pad * 2) / _room.Depth);
            _left = (width - _room.Width * _scale) / 2f;
            var height = _room.Depth * _scale + Pad * 2;
            if (Math.Abs(resolvedStyle.height - height) > 1f) style.height = height;

            for (var i = 0; i < _receiverLabels.Count && i < _room.Receivers.Count; i++)
            {
                var r = _room.Receivers[i];
                var p = ToView(r.X, r.Z);
                // Outside the box, past the nearer of the back and front walls, so a label never
                // covers a tool even for a board that sits in from its corner.
                var back = r.Z - _room.MinZ > _room.Depth / 2f;
                Place(_receiverLabels[i], p.x, back ? Pad - 20f : Pad + _room.Depth * _scale + 20f);
            }
            Place(_door, width / 2f, Pad + _room.Depth * _scale + 20f);
            _youLabel.style.display = _you != null ? DisplayStyle.Flex : DisplayStyle.None;
            if (_you != null)
            {
                var p = ToView(Mathf.Clamp(_you.X, _room.MinX, _room.MaxX), Mathf.Clamp(_you.Z, _room.MinZ, _room.MaxZ));
                Place(_youLabel, p.x, p.y + 26f);
            }
        }

        private static void Place(VisualElement label, float x, float y)
        {
            label.style.left = x;
            label.style.top = y;
        }

        // Room x to the right, room z up the page: the door wall is at the bottom.
        private Vector2 ToView(float x, float z) =>
            new Vector2(_left + (x - _room.MinX) * _scale, Pad + (_room.MaxZ - z) * _scale);

        private void Draw(MeshGenerationContext context)
        {
            if (_room == null || _scale <= 0f) return;
            var painter = context.painter2D;
            var topLeft = ToView(_room.MinX, _room.MaxZ);
            var bottomRight = ToView(_room.MaxX, _room.MinZ);

            painter.fillColor = Floor;
            painter.strokeColor = Wall;
            painter.lineWidth = 4f;
            painter.BeginPath();
            painter.MoveTo(topLeft);
            painter.LineTo(new Vector2(bottomRight.x, topLeft.y));
            painter.LineTo(bottomRight);
            painter.LineTo(new Vector2(topLeft.x, bottomRight.y));
            painter.ClosePath();
            painter.Fill();
            painter.Stroke();

            // One-metre grid, so a reader can judge a distance.
            painter.strokeColor = Grid;
            painter.lineWidth = 2f;
            painter.BeginPath();
            for (var x = Mathf.Ceil(_room.MinX + 0.01f); x < _room.MaxX; x++)
            {
                painter.MoveTo(ToView(x, _room.MaxZ));
                painter.LineTo(ToView(x, _room.MinZ));
            }
            for (var z = Mathf.Ceil(_room.MinZ + 0.01f); z < _room.MaxZ; z++)
            {
                painter.MoveTo(ToView(_room.MinX, z));
                painter.LineTo(ToView(_room.MaxX, z));
            }
            painter.Stroke();

            painter.fillColor = Receiver;
            foreach (var r in _room.Receivers)
            {
                var p = ToView(r.X, r.Z);
                Square(painter, p, 10f);
            }

            if (_you != null)
            {
                var me = ToView(Mathf.Clamp(_you.X, _room.MinX, _room.MaxX), Mathf.Clamp(_you.Z, _room.MinZ, _room.MaxZ));
                var mine = _youStale ? StaleDot : You;
                painter.fillColor = new Color(mine.r, mine.g, mine.b, 0.18f);
                Circle(painter, me, (0.25f + (1f - _you.Confidence) * 0.75f) * _scale);
                painter.fillColor = mine;
                Circle(painter, me, 11f);
            }

            if (_position == null) return;
            var dot = ToView(Mathf.Clamp(_position.X, _room.MinX, _room.MaxX), Mathf.Clamp(_position.Z, _room.MinZ, _room.MaxZ));
            var colour = _stale ? StaleDot : Dot;
            var haloMetres = 0.25f + (1f - _position.Confidence) * 0.75f;
            painter.fillColor = new Color(colour.r, colour.g, colour.b, 0.22f);
            Circle(painter, dot, haloMetres * _scale);
            painter.fillColor = colour;
            Circle(painter, dot, 14f);
        }

        private static void Square(Painter2D painter, Vector2 centre, float half)
        {
            painter.BeginPath();
            painter.MoveTo(centre + new Vector2(-half, -half));
            painter.LineTo(centre + new Vector2(half, -half));
            painter.LineTo(centre + new Vector2(half, half));
            painter.LineTo(centre + new Vector2(-half, half));
            painter.ClosePath();
            painter.Fill();
        }

        private static void Circle(Painter2D painter, Vector2 centre, float radius)
        {
            painter.BeginPath();
            painter.Arc(centre, radius, 0f, 360f);
            painter.ClosePath();
            painter.Fill();
        }
    }
}
