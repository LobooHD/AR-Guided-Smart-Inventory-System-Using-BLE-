using System;

namespace GP.Core.Services
{
    /// <summary>
    /// A chip held against the phone can be reported several times, and people tap twice. The same
    /// chip again within the window counts once (the window restarts on every repeat); a different
    /// chip always counts. Pure, so it is unit tested with a fake clock.
    /// </summary>
    public sealed class ScanDebouncer
    {
        public static readonly TimeSpan DefaultWindow = TimeSpan.FromSeconds(2);

        private readonly TimeSpan _window;
        private string _lastTag;
        private DateTime _lastAt;

        public ScanDebouncer(TimeSpan? window = null)
        {
            _window = window ?? DefaultWindow;
        }

        public bool ShouldHandle(string tagId, DateTime now)
        {
            if (string.IsNullOrEmpty(tagId)) return false;
            // A clock that jumped backwards never swallows a scan.
            var repeat = tagId == _lastTag && now >= _lastAt && now - _lastAt < _window;
            _lastTag = tagId;
            _lastAt = now;
            return !repeat;
        }
    }
}
