using System;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// A small banner at the top of the app for a check alert that arrives while the app is open (Android
    /// shows nothing by itself then). The tool and one line; a tap opens the check; it goes away by itself
    /// after a few seconds. Sits over every screen, inside the safe area.
    /// </summary>
    public sealed class CheckBanner
    {
        public const long ShownForMs = 6000;
        private const long FadeMs = 220;
        private const float Gap = 36f;

        private readonly VisualElement _host, _root, _banner;
        private readonly Label _title, _body;
        private IVisualElementScheduledItem _hide;
        private Action _onTap;
        private int _shown;

        public CheckBanner(VisualElement host, VisualTreeAsset layout)
        {
            _host = host ?? throw new ArgumentNullException(nameof(host));
            _root = (layout ?? throw new ArgumentNullException(nameof(layout))).Instantiate();
            _root.pickingMode = PickingMode.Ignore;
            _root.style.position = Position.Absolute;
            _root.style.display = DisplayStyle.None;
            _banner = _root.Q<VisualElement>("banner");
            _title = _root.Q<Label>("banner-title");
            _body = _root.Q<Label>("banner-body");
            _banner.AddManipulator(new Clickable(Tap));
            _host.Add(_root);
            _host.RegisterCallback<GeometryChangedEvent>(_ => Place());
        }

        public bool IsShowing => _onTap != null;

        public void Show(string title, string body, Action onTap)
        {
            var shown = ++_shown;
            _title.text = title ?? string.Empty;
            _body.text = body ?? string.Empty;
            _onTap = onTap ?? (() => { });
            // Screens are added to the host the first time they open, after the banner: stay on top.
            _root.BringToFront();
            Place();
            _root.style.display = DisplayStyle.Flex;
            // One frame later, so the slide-in runs from the hidden look.
            _root.schedule.Execute(() =>
            {
                if (shown == _shown) _banner.RemoveFromClassList("gp-banner--away");
            }).StartingIn(16);
            _hide?.Pause();
            _hide = _root.schedule.Execute(Hide).StartingIn(ShownForMs);
        }

        public void Hide()
        {
            var shown = ++_shown;
            _hide?.Pause();
            _hide = null;
            _onTap = null;
            _banner.AddToClassList("gp-banner--away");
            _root.schedule.Execute(() =>
            {
                if (shown == _shown) _root.style.display = DisplayStyle.None;
            }).StartingIn(FadeMs);
        }

        private void Tap()
        {
            var tap = _onTap;
            if (tap == null) return;
            Hide();
            tap();
        }

        // The host is padded by the safe area (SafeArea.Apply); an absolute child is placed from the
        // host's padding edge, so the padding is added here to stay clear of the camera cut-out.
        private void Place()
        {
            var host = _host.resolvedStyle;
            _root.style.left = host.paddingLeft + Gap;
            _root.style.right = host.paddingRight + Gap;
            _root.style.top = host.paddingTop + Gap / 2;
        }
    }
}
