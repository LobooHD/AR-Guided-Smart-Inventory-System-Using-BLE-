using GP.Core.Services;
using UnityEngine;

namespace GP.Infrastructure.Persistence
{
    /// <summary>
    /// "Remember me" stored in PlayerPrefs. PlayerPrefs is plain text on the device, which is
    /// why only the email and a flag go here. The login token is kept by Firebase in Android's
    /// private app storage, and the password is never stored at all.
    /// </summary>
    public sealed class PlayerPrefsSessionPreferences : ISessionPreferences
    {
        private const string RememberKey = "gp.session.remember";
        private const string EmailKey = "gp.session.email";

        public bool RememberMe => PlayerPrefs.GetInt(RememberKey, 0) == 1;

        public string RememberedEmail => PlayerPrefs.GetString(EmailKey, string.Empty);

        public void Remember(string email)
        {
            PlayerPrefs.SetInt(RememberKey, 1);
            PlayerPrefs.SetString(EmailKey, email ?? string.Empty);
            PlayerPrefs.Save();
        }

        public void Forget()
        {
            PlayerPrefs.DeleteKey(RememberKey);
            PlayerPrefs.DeleteKey(EmailKey);
            PlayerPrefs.Save();
        }
    }
}
