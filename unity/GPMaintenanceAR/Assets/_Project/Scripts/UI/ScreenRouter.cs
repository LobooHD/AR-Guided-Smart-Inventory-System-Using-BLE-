using System;
using System.Collections.Generic;
using UnityEngine.UIElements;

namespace GP.UI
{
    /// <summary>
    /// Shows one screen at a time inside a single UIDocument and keeps a back stack.
    /// Screens are built lazily the first time they are opened.
    /// </summary>
    public sealed class ScreenRouter
    {
        private readonly VisualElement _host;
        private readonly Dictionary<ScreenId, (VisualTreeAsset layout, ScreenController controller)> _registry =
            new Dictionary<ScreenId, (VisualTreeAsset, ScreenController)>();
        private readonly Dictionary<ScreenId, VisualElement> _built = new Dictionary<ScreenId, VisualElement>();
        private readonly Stack<(ScreenId id, object argument)> _history = new Stack<(ScreenId, object)>();

        private ScreenId? _current;
        private object _currentArgument;

        public ScreenRouter(VisualElement host)
        {
            _host = host ?? throw new ArgumentNullException(nameof(host));
        }

        public event Action<ScreenId> Navigated;

        public ScreenId? Current => _current;

        /// <summary>True when that screen is open with that argument (for example the same tool's page).</summary>
        public bool IsShowing(ScreenId id, object argument) =>
            _current == id && Equals(_currentArgument, argument);

        /// <summary>
        /// Replaces what the open screen was opened with, so that Back returns to it as it is now
        /// (the tool picked inside the screen) and not as it was opened.
        /// </summary>
        public void UpdateCurrentArgument(object argument) => _currentArgument = argument;

        public void Register(ScreenId id, VisualTreeAsset layout, ScreenController controller)
        {
            if (layout == null) throw new ArgumentNullException(nameof(layout), $"Missing layout for {id}");
            _registry[id] = (layout, controller ?? throw new ArgumentNullException(nameof(controller)));
        }

        /// <summary>Opens a screen. Top-level tabs clear the back stack so Back never leaves the app's main area.</summary>
        public void Navigate(ScreenId id, object argument = null, bool clearHistory = false)
        {
            if (clearHistory) _history.Clear();
            if (_current.HasValue && !clearHistory) _history.Push((_current.Value, _currentArgument));
            Show(id, argument);
        }

        public bool Back()
        {
            if (_history.Count == 0) return false;
            var (id, argument) = _history.Pop();
            Show(id, argument);
            return true;
        }

        /// <summary>
        /// The phone's Back button: the open screen's own step back, else the previous screen, else
        /// the Home tab. False on Home and Login, where Back should leave the app.
        /// </summary>
        public bool GoBack()
        {
            if (!_current.HasValue) return false;
            if (_registry[_current.Value].controller.OnBack()) return true;
            if (Back()) return true;
            if (_current == ScreenId.Home || _current == ScreenId.Login) return false;
            Navigate(ScreenId.Home, clearHistory: true);
            return true;
        }

        private void Show(ScreenId id, object argument)
        {
            if (!_registry.TryGetValue(id, out var entry))
                throw new InvalidOperationException($"Screen {id} was never registered.");

            if (_current.HasValue)
            {
                _registry[_current.Value].controller.OnHide();
                _built[_current.Value].style.display = DisplayStyle.None;
            }

            if (!_built.TryGetValue(id, out var root))
            {
                root = entry.layout.Instantiate();
                root.style.flexGrow = 1;
                _host.Add(root);
                _built[id] = root;
                entry.controller.Attach(root, this);
            }

            root.style.display = DisplayStyle.Flex;
            _current = id;
            _currentArgument = argument;
            entry.controller.OnShow(argument);
            Navigated?.Invoke(id);
        }
    }
}
