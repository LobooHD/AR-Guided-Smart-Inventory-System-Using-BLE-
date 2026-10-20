using UnityEngine.UIElements;

namespace GP.UI
{
    /// <summary>
    /// Base for one screen. The router clones the screen's UXML, calls <see cref="Bind"/> once,
    /// then <see cref="OnShow"/> / <see cref="OnHide"/> each time the user moves between screens.
    /// Screens never talk to each other directly; they ask the router to navigate.
    /// </summary>
    public abstract class ScreenController
    {
        protected VisualElement Root { get; private set; }
        protected ScreenRouter Router { get; private set; }

        internal void Attach(VisualElement root, ScreenRouter router)
        {
            Root = root;
            Router = router;
            Bind();
        }

        /// <summary>Find elements and hook up buttons. Runs once.</summary>
        protected abstract void Bind();

        /// <summary><paramref name="argument"/> is whatever the caller passed to Navigate (for example an equipment id).</summary>
        public virtual void OnShow(object argument) { }

        /// <summary>Stop listeners and timers here so hidden screens cost nothing.</summary>
        public virtual void OnHide() { }

        /// <summary>
        /// The phone's Back button, asked before the router goes back a screen. Return true when the
        /// screen handled it itself (for example a step inside the screen).
        /// </summary>
        public virtual bool OnBack() => false;

        protected T Q<T>(string name) where T : VisualElement => Root.Q<T>(name);

        protected static void SetVisible(VisualElement element, bool visible) =>
            element?.EnableInClassList("gp-hidden", !visible);
    }
}
