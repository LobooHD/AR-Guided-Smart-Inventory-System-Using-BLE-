using GP.Core.Domain;

namespace GP.Core.Push
{
    /// <summary>Who gets check alerts on their phone, and when to ask Android for permission to show them.</summary>
    public static class PushPolicy
    {
        /// <summary>Android 13 (API 33) is the first version that asks before an app may show notifications.</summary>
        public const int FirstAndroidThatAsks = 33;

        /// <summary>Technicians and admins with an active account. The rules refuse anyone else's registration.</summary>
        public static bool ShouldRegister(UserProfile user) =>
            user != null && user.Active && !string.IsNullOrEmpty(user.Uid) && user.Role >= UserRole.Technician;

        /// <summary>"android", "ios", or null on anything else (the Editor), where nothing is registered.</summary>
        public static string Platform(bool android, bool ios) => android ? "android" : ios ? "ios" : null;

        /// <summary>
        /// Ask once per installation, right after a technician or admin signs in, and only where Android
        /// asks at all. A "no" is final: the person can still turn alerts on in the phone's settings.
        /// </summary>
        public static bool ShouldAskForPermission(UserProfile user, int androidApiLevel, bool alreadyGranted, bool askedBefore) =>
            ShouldRegister(user) && androidApiLevel >= FirstAndroidThatAsks && !alreadyGranted && !askedBefore;
    }
}
