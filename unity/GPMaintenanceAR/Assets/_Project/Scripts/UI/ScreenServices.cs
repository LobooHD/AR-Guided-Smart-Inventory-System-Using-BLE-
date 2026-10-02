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
        public ScreenServices(SessionStartup session, IEquipmentRepository equipment, IGuidanceSession guidance)
        {
            Session = session;
            Equipment = equipment;
            Guidance = guidance;
        }

        public SessionStartup Session { get; }
        public IEquipmentRepository Equipment { get; }
        public IGuidanceSession Guidance { get; }

        /// <summary>Set after sign-in, cleared on sign-out.</summary>
        public UserProfile CurrentUser { get; set; }
    }
}
