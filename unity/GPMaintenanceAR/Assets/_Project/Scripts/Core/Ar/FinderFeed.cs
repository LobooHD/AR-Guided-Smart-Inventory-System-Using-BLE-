using System;
using System.Collections.Generic;
using GP.Core.Domain;
using GP.Core.Services;

namespace GP.Core.Ar
{
    /// <summary>
    /// What the receivers say during one search with the camera view: where the tool is, where
    /// this phone is, the rooms' names, and every fresh track of the phone as it arrives.
    /// </summary>
    internal sealed class FinderFeed
    {
        private readonly IPositionsRepository _positions;
        private readonly string _phoneBeaconId;
        private IDisposable _toolWatch, _phoneWatch, _roomsWatch;
        private IReadOnlyDictionary<string, RoomPlan> _rooms;
        private string _lastRun;
        private double _lastSentMs = double.NaN;

        public FinderFeed(IPositionsRepository positions, string phoneBeaconId)
        {
            _positions = positions;
            _phoneBeaconId = phoneBeaconId;
        }

        public ToolPosition Tool { get; private set; }

        /// <summary>
        /// Where the receivers place this phone, as the server last said. Never the phone's own
        /// cached copy: that can be from yesterday and another room.
        /// </summary>
        public ToolPosition Phone { get; private set; }

        /// <summary>The tool's place was asked for and answered, if only with "never placed".</summary>
        public bool ToolAnswered { get; private set; }
        public bool CannotRead { get; private set; }

        /// <summary><paramref name="onTrack"/> gets each fresh track of the phone, once, as it arrives.</summary>
        public void Start(string toolBeaconId, Action<ToolPosition> onTool, Action<PhoneTrack> onTrack)
        {
            Stop();
            if (_positions == null) return;
            _roomsWatch = _positions.WatchRooms(rooms => _rooms = rooms, _ => { });
            if (!string.IsNullOrEmpty(toolBeaconId))
            {
                _toolWatch = _positions.WatchPosition(toolBeaconId,
                    (position, _) =>
                    {
                        Tool = position;
                        ToolAnswered = true;
                        CannotRead = false;
                        onTool(position);
                    },
                    _ => CannotRead = true);
            }
            if (string.IsNullOrEmpty(_phoneBeaconId)) return;
            _phoneWatch = _positions.WatchPosition(_phoneBeaconId,
                (position, fromCache) =>
                {
                    // The phone's cache answers first, with a document that may be hours old; and a
                    // change of metadata alone delivers the same document again. Neither is news.
                    if (fromCache) return;
                    Phone = position;
                    var track = position?.Track;
                    if (track == null || (track.Run == _lastRun && track.SentMs == _lastSentMs)) return;
                    _lastRun = track.Run;
                    _lastSentMs = track.SentMs;
                    onTrack(track);
                },
                _ => { });
        }

        public void Stop()
        {
            _toolWatch?.Dispose();
            _phoneWatch?.Dispose();
            _roomsWatch?.Dispose();
            _toolWatch = _phoneWatch = _roomsWatch = null;
            Tool = Phone = null;
            _rooms = null;
            CannotRead = ToolAnswered = false;
            _lastRun = null;
            _lastSentMs = double.NaN;
        }

        /// <summary>The tool's room by name, its id where the plan isn't known, null without a tool.</summary>
        public string ToolRoomName()
        {
            var id = Tool?.RoomId;
            if (string.IsNullOrEmpty(id)) return null;
            // Null until the room's name has arrived: its id is no word to show a worker.
            return _rooms != null && _rooms.TryGetValue(id, out var room) ? room.Name : null;
        }
    }
}
