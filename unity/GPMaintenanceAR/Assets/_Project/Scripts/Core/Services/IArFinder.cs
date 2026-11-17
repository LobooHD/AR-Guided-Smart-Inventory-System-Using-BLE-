using GP.Core.Ar;

namespace GP.Core.Services
{
    /// <summary>Whether this phone can show the camera view at all.</summary>
    public enum ArSupport
    {
        /// <summary>Still being checked (the first second after launch).</summary>
        Unknown,
        Supported,
        Unsupported,
    }

    /// <summary>
    /// The camera view for finding a tool (ADR 0008), as screens see it. Screens never touch the AR
    /// packages; they begin a search, read <see cref="State"/> a few times a second, and end it.
    /// </summary>
    public interface IArFinder
    {
        ArSupport Support { get; }

        /// <summary>What to show right now. <see cref="ArFinderState.Off"/> while no search runs.</summary>
        ArFinderState State { get; }

        /// <summary>
        /// Asks for the camera if needed, switches it on and starts looking for the tool with this
        /// (normalized) beacon id. The answer comes through <see cref="State"/>.
        /// </summary>
        void Begin(string toolBeaconId);

        /// <summary>Camera off, nothing watched. Safe to call at any time, any number of times.</summary>
        void End();
    }
}
