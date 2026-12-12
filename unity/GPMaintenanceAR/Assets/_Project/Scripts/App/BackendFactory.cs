using System.Threading.Tasks;
using GP.Core.Services;
using GP.Infrastructure.Demo;
using GP.Infrastructure.Persistence;
using UnityEngine;
#if GP_FIREBASE
using GP.Firebase;
#endif

namespace GP.App
{
    /// <summary>
    /// Picks the real Firebase backend when the Firebase SDK is installed, or the in-memory demo
    /// in the Editor when it is not. A device build without Firebase refuses to start rather than
    /// quietly running on fake data. Check alerts need the Firebase messaging package as well;
    /// without it the app runs as before, with no alerts.
    /// </summary>
    internal static class BackendFactory
    {
        public static async Task<(IAuthService auth, IEquipmentRepository equipment, IPositionsRepository positions, IChecksRepository checks, IAssistantRepository assistant, IPushService push)> CreateAsync()
        {
#if GP_FIREBASE
            if (await FirebaseBootstrap.InitializeAsync())
                return (new FirebaseAuthService(), new FirestoreEquipmentRepository(), new FirestorePositionsRepository(), new FirestoreChecksRepository(),
                    new FirestoreAssistantRepository(), CreatePush());

            Debug.LogError("Firebase failed to start. Check google-services.json and Google Play services.");
            return (null, null, null, null, null, null);
#else
            await Task.CompletedTask;
            if (Application.isEditor)
            {
                Debug.LogWarning("Firebase SDK not installed: running on demo data. See docs/setup/getting-started.md.");
                return (new DemoAuthService(), new InMemoryEquipmentRepository(), new InMemoryPositionsRepository(), new InMemoryChecksRepository(),
                    new InMemoryAssistantRepository(), new NullPushService());
            }

            Debug.LogError("This build has no Firebase SDK. Install it before building for a device.");
            return (null, null, null, null, null, null);
#endif
        }

#if GP_FIREBASE
        private static IPushService CreatePush()
        {
#if GP_FIREBASE_MESSAGING
            return new FirebasePushService(PushDeviceId.Get());
#else
            Debug.LogWarning("Firebase messaging is not installed: no check alerts on this phone. See docs/setup/getting-started.md.");
            return new NullPushService();
#endif
        }
#endif
    }
}
