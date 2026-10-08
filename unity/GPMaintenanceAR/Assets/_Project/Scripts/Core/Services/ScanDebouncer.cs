using System;

namespace GP.Core.Services
{
    /// <summary>
    /// A phone held against a tool's beacon can drift in and out of "immediate" several times a
    /// second. The same beacon again within the window counts once (the window restarts on every
    /// repeat); a different beacon always counts. Pure, so it is unit tested with a fake clock.
    /// </summary>
    public sealed class ScanDebouncer
    {
        public static readonly TimeSpan DefaultWindow = TimeSpan.FromSeconds(2);

        private readonly TimeSpan _window;
        private string _lastId;
        private DateTime _lastAt;

        public ScanDebouncer(TimeSpan? window = null)
        {
            _window = window ?? DefaultWindow;
        }

        public bool ShouldHandle(string id, DateTime now)
        {
            if (string.IsNullOrEmpty(id)) return false;
            // A clock that jumped backwards never swallows a scan.
            var repeat = id == _lastId && now >= _lastAt && now - _lastAt < _window;
            _lastId = id;
            _lastAt = now;
            return !repeat;
        }
    }
}
