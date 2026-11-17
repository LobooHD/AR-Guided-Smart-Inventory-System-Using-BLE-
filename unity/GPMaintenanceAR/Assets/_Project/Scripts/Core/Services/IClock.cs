using System.Diagnostics;

namespace GP.Core.Services
{
    /// <summary>
    /// One clock for everything that has to be compared: when a position arrived and where the
    /// camera was. Seconds since some start; never goes back; not the time of day.
    /// </summary>
    public interface IClock
    {
        double Seconds { get; }
    }

    /// <summary>
    /// The device's steady clock. Never mix it with the time of day (which a network sync can move)
    /// or with a frame's time: only this clock's own readings can be subtracted from each other.
    /// </summary>
    public sealed class MonotonicClock : IClock
    {
        // Not static: each instance starts at zero, so tests and an Editor reload begin clean.
        private readonly long _start = Stopwatch.GetTimestamp();

        public double Seconds => (Stopwatch.GetTimestamp() - _start) / (double)Stopwatch.Frequency;
    }
}
