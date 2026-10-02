using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Services;

namespace GP.UI
{
    /// <summary>
    /// What screens are allowed to use. Built once by the app's composition root and handed
    /// to every screen, instead of screens reaching for singletons.
    /// </summary>
    public sealed class ScreenServices
    {
        public ScreenServices(SessionStartup session, IEquipmentRepository equipment, IGuidanceSession guidance, ITagReader tagReader)
        {
            Session = session;
            Equipment = equipment;
            Guidance = guidance;
            TagReader = tagReader;
        }

        public SessionStartup Session { get; }
        public IEquipmentRepository Equipment { get; }
        public IGuidanceSession Guidance { get; }

        /// <summary>Screens only read whether scanning works here; the app owns starting and stopping it.</summary>
        public ITagReader TagReader { get; }

        /// <summary>Set after sign-in, cleared on sign-out.</summary>
        public UserProfile CurrentUser { get; set; }
    }

    /// <summary>
    /// Navigation argument for the equipment page when a scanned chip isn't linked to any tool,
    /// so the person sees why nothing opened instead of nothing happening.
    /// </summary>
    public sealed class UnknownTag
    {
        public static readonly UnknownTag Instance = new UnknownTag();

        private UnknownTag() { }
    }
}
