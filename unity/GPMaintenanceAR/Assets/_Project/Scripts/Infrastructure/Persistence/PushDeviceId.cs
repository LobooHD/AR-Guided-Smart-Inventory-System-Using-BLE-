using System;
using GP.Core.Push;
using UnityEngine;

namespace GP.Infrastructure.Persistence
{
    /// <summary>
    /// This installation's name in its alert registration (<c>pushTokens/{uid}_{device}</c>): a random id
    /// made the first time it is needed and kept in PlayerPrefs, so the same phone always overwrites its
    /// own document. Random rather than the hardware id, which says more about the phone than needed.
    /// </summary>
    public static class PushDeviceId
    {
        private const string Key = "gp.push.device";

        public static string Get()
        {
            var stored = PushDevice.Clean(PlayerPrefs.GetString(Key, string.Empty));
            if (stored != null && stored.Length >= 16) return stored;
            var made = PushDevice.Clean(Guid.NewGuid().ToString("N"));
            PlayerPrefs.SetString(Key, made);
            PlayerPrefs.Save();
            return made;
        }
    }
}
