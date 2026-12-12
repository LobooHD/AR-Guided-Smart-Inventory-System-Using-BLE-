using System.Threading.Tasks;
using GP.Core.Services;
using GP.Infrastructure.Demo;
using UnityEngine;
#if GP_FIREBASE
using GP.Firebase;
#endif

namespace GP.App
{
    /// <summary>
    /// Picks the real Firebase backend when the Firebase SDK is installed, or the in-memory demo
    /// in the Editor when it is not. A device build without Firebase refuses to start rather than
    /// quietly running on fake data.
    /// </summary>
    internal static class BackendFactory
    {
        public static async Task<(IAuthService auth, IEquipmentRepository equipment, IPositionsRepository positions, IChecksRepository checks, IAssistantRepository assistant)> CreateAsync()
        {
#if GP_FIREBASE
            if (await FirebaseBootstrap.InitializeAsync())
                return (new FirebaseAuthService(), new FirestoreEquipmentRepository(), new FirestorePositionsRepository(), new FirestoreChecksRepository(),
                    new FirestoreAssistantRepository());

            Debug.LogError("Firebase failed to start. Check google-services.json and Google Play services.");
            return (null, null, null, null, null);
#else
            await Task.CompletedTask;
            if (Application.isEditor)
            {
                Debug.LogWarning("Firebase SDK not installed: running on demo data. See docs/setup/getting-started.md.");
                return (new DemoAuthService(), new InMemoryEquipmentRepository(), new InMemoryPositionsRepository(), new InMemoryChecksRepository(),
                    new InMemoryAssistantRepository());
            }

            Debug.LogError("This build has no Firebase SDK. Install it before building for a device.");
            return (null, null, null, null, null);
#endif
        }
    }
}
