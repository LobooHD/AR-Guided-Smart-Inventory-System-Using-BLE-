using GP.Core.Ar;
using GP.Core.Services;

namespace GP.Infrastructure.Demo
{
    /// <summary>
    /// Stand-in for the camera view where the scene has none (a scene not rebuilt since the view
    /// was added). The app runs with the room map alone.
    /// </summary>
    public sealed class NullArFinder : IArFinder
    {
        public ArSupport Support => ArSupport.Unsupported;
        public ArFinderState State => ArFinderState.Off;
        public void Begin(string toolBeaconId) { }
        public void End() { }
    }
}
