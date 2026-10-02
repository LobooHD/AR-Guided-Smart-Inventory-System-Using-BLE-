using System.Threading.Tasks;
using Firebase;
using Firebase.Firestore;

namespace GP.Firebase
{
    /// <summary>One-time Firebase start-up. Call before creating any other Firebase class.</summary>
    public static class FirebaseBootstrap
    {
        public static async Task<bool> InitializeAsync()
        {
            var status = await FirebaseApp.CheckAndFixDependenciesAsync();
            if (status != DependencyStatus.Available) return false;

            // Keeps a local copy of what the user has seen, so the equipment list and recent
            // pages still open in a dead zone. Writes made offline sync when signal returns.
            FirebaseFirestore.DefaultInstance.Settings.PersistenceEnabled = true;
            return true;
        }
    }
}
