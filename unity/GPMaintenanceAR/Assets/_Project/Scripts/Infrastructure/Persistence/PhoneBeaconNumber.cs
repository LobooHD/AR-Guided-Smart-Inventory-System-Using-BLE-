using UnityEngine;

namespace GP.Infrastructure.Persistence
{
    /// <summary>
    /// The minor number this phone broadcasts as a beacon (major <see cref="GP.Core.Domain.BeaconId.PersonMajor"/>),
    /// so the room's receivers tell one person's phone from another. Picked at random the first time
    /// the app runs and kept in PlayerPrefs for the life of the installation; it says nothing about
    /// who is signed in. Two phones picking the same number is a 1 in 65535 chance per pair, which
    /// is fine for the handful of phones a site has.
    /// </summary>
    public sealed class PhoneBeaconNumber
    {
        private const string MinorKey = "gp.phone.minor";
        private const int MinMinor = 1;
        private const int MaxMinor = 0xFFFF;

        public PhoneBeaconNumber()
        {
            var stored = PlayerPrefs.GetInt(MinorKey, 0);
            if (stored >= MinMinor && stored <= MaxMinor)
            {
                Minor = stored;
                return;
            }
            // Range's upper bound is exclusive.
            Minor = Random.Range(MinMinor, MaxMinor + 1);
            PlayerPrefs.SetInt(MinorKey, Minor);
            PlayerPrefs.Save();
        }

        public int Minor { get; }
    }
}
