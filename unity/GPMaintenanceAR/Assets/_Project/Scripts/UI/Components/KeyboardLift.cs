using System;
using UnityEngine;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// Keeps a screen's bottom (the chat's box to type in) above the phone's on-screen keyboard. Unity
    /// draws the app full screen and the keyboard slides over it, so nothing moves by itself: while the
    /// keyboard is up, the screen's bottom padding is made as tall as the part of the screen it covers.
    /// If the phone shrinks the app instead, the shrink is taken off, so the box is never lifted twice.
    /// Checked ten times a second while the screen is open. The first screen with a text box at the
    /// bottom; the others have theirs near the top, where the keyboard doesn't reach.
    /// </summary>
    public sealed class KeyboardLift
    {
        // A little air between the box and the keyboard.
        private const float Gap = 18f;

        private readonly VisualElement _target;
        private readonly Action<bool> _onKeyboard;
        private IVisualElementScheduledItem _check;
        private int _fullHeight;
        private float _applied;
        private bool _up;

        /// <param name="target">The screen element whose bottom padding is set (the screen's own padding comes back after).</param>
        /// <param name="onKeyboard">Told when the keyboard comes up (true) and goes (false), to hide the tab bar meanwhile.</param>
        public KeyboardLift(VisualElement target, Action<bool> onKeyboard)
        {
            _target = target ?? throw new ArgumentNullException(nameof(target));
            _onKeyboard = onKeyboard;
        }

        public void Start()
        {
            _fullHeight = Screen.height;
            if (_check == null) _check = _target.schedule.Execute(Check).Every(100);
            else _check.Resume();
        }

        public void Stop()
        {
            _check?.Pause();
            Apply(0f, false);
        }

        private void Check()
        {
            var visible = TouchScreenKeyboard.isSupported && TouchScreenKeyboard.visible;
            if (!visible)
            {
                _fullHeight = Screen.height;
                Apply(0f, false);
                return;
            }

            var panelRoot = _target.panel?.visualTree;
            if (panelRoot == null || Screen.width <= 0) return;
            var panelWidth = panelRoot.layout.width;
            var panelHeight = panelRoot.layout.height;
            if (panelWidth <= 0f || panelHeight <= 0f) return;

            // Screen pixels to UI units (the panel is scaled by width), as SafeArea does.
            var scale = panelWidth / Screen.width;
            var shrunk = Mathf.Max(0, _fullHeight - Screen.height);
            var covered = Mathf.Max(0f, TouchScreenKeyboard.area.height - shrunk) * scale;
            var keyboardTop = panelHeight - covered;
            // How far the screen's bottom edge reaches under the keyboard. The element's own padding
            // doesn't move that edge, so this stays the same once the padding is applied.
            var under = _target.worldBound.yMax - keyboardTop;
            Apply(under > 0f ? under + Gap : 0f, true);
        }

        private void Apply(float lift, bool keyboardUp)
        {
            if (keyboardUp != _up)
            {
                _up = keyboardUp;
                _onKeyboard?.Invoke(keyboardUp);
            }
            if (Mathf.Abs(lift - _applied) < 1f) return;
            _applied = lift;
            // Null gives the padding back to the stylesheet.
            _target.style.paddingBottom = lift > 0f ? new StyleLength(lift) : new StyleLength(StyleKeyword.Null);
        }
    }
}
