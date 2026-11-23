using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Services;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// The Find screen's "Where it is" card: where the room's receivers place the chosen tool, live
    /// (ADR 0006), drawn on a map of the room together with the person's own dot when the receivers
    /// place the phone too (ADR 0007). It watches the positions and draws the card; the screen is
    /// told whenever something changed, to redraw what depends on it.
    /// </summary>
    internal sealed class FinderRoomCard
    {
        // Firestore gives the cached copy first even online, so the card only says "offline" once
        // answers have been coming from the phone's cache for a few seconds.
        private static readonly TimeSpan OfflineAfter = TimeSpan.FromSeconds(3);

        private readonly ScreenServices _services;
        private readonly Action _onChanged;
        private readonly VisualElement _card;
        private readonly Label _where, _detail, _youLine, _legend;
        private readonly RoomPlanView _plan;
        private IDisposable _positionWatch, _roomsWatch, _youWatch;
        // Where the receivers place this phone (it broadcasts as a beacon of its own).
        private ToolPosition _you;
        private ToolPosition _position;
        private Exception _positionError;
        // Nothing is shown until the first answer, so opening a tool doesn't flash "we don't know yet".
        private bool _positionLoaded;
        // When the answers started coming from the phone's cache.
        private DateTime? _cachedSince;
        private IReadOnlyDictionary<string, RoomPlan> _rooms;

        public FinderRoomCard(VisualElement root, ScreenServices services, Action onChanged)
        {
            _services = services;
            _onChanged = onChanged;
            _card = root.Q<VisualElement>("finder-room");
            _where = root.Q<Label>("room-where");
            _detail = root.Q<Label>("room-detail");
            _youLine = root.Q<Label>("room-you");
            _legend = root.Q<Label>("room-legend");
            _plan = new RoomPlanView();
            root.Q<VisualElement>("room-plan-slot").Add(_plan);
        }

        /// <summary>The watched tool's beacon, normalized, or null when it has none.</summary>
        public string ToolBeaconId { get; private set; }

        /// <summary>True at a site with receivers: there is a room to draw.</summary>
        public bool HasRooms => _rooms != null && _rooms.Count > 0;

        public void Watch(string beaconId)
        {
            var normalized = BeaconId.TryNormalize(beaconId, out var n) ? n : null;
            if (normalized != null && normalized == ToolBeaconId && _positionWatch != null)
            {
                _onChanged();
                return;
            }
            StopTool();
            ToolBeaconId = normalized;
            _roomsWatch ??= _services.Positions?.WatchRooms(
                rooms =>
                {
                    _rooms = rooms;
                    _onChanged();
                },
                _ => { });
            // The phone's own dot. A phone that can't broadcast simply never gets one.
            if (_services.PhoneBeaconId != null)
            {
                _youWatch ??= _services.Positions?.WatchPosition(_services.PhoneBeaconId,
                    (you, _) =>
                    {
                        _you = you;
                        _onChanged();
                    },
                    _ => { });
            }
            if (normalized != null && _services.Positions != null)
            {
                _positionWatch = _services.Positions.WatchPosition(normalized,
                    (position, fromCache) =>
                    {
                        if (normalized != ToolBeaconId) return;
                        _position = position;
                        _positionError = null;
                        _positionLoaded = true;
                        _cachedSince = fromCache ? _cachedSince ?? DateTime.UtcNow : (DateTime?)null;
                        _onChanged();
                    },
                    e =>
                    {
                        if (normalized != ToolBeaconId) return;
                        _positionError = e;
                        _positionLoaded = true;
                        _onChanged();
                    });
            }
            _onChanged();
        }

        /// <summary>Stops following the tool; the room plans and the person's dot stay for the next one.</summary>
        public void StopTool()
        {
            _positionWatch?.Dispose();
            _positionWatch = null;
            ToolBeaconId = null;
            _position = null;
            _positionError = null;
            _positionLoaded = false;
            _cachedSince = null;
        }

        /// <summary>Stops everything, for when the screen is left.</summary>
        public void StopAll()
        {
            StopTool();
            _roomsWatch?.Dispose();
            _roomsWatch = null;
            _youWatch?.Dispose();
            _youWatch = null;
            _you = null;
            _rooms = null;
        }

        /// <summary>
        /// Shown only where there is something to say: a tool with a beacon, at a site with receivers
        /// (a room plan) or that the receivers have placed. Without receivers the card stays away.
        /// Called on every change and twice a second, because "20 seconds ago" keeps counting.
        /// </summary>
        public void Draw()
        {
            var hasRooms = HasRooms;
            var now = DateTime.UtcNow;
            var settling = _cachedSince.HasValue && now - _cachedSince.Value < OfflineAfter;
            // A failed read alone doesn't show it: where the rules for positions aren't deployed every
            // tool would say "can't show where it is" at a site that has no receivers.
            var show = ToolBeaconId != null && _positionLoaded && !settling && (hasRooms || _position != null);
            SetVisible(_card, show);
            if (!show) return;

            if (_positionError != null)
            {
                _where.text = "Can't show where it is";
                _detail.text = FailureText.ForLoad(_positionError, "We can't show where this tool is right now. Check the phone's internet.");
                SetVisible(_plan, false);
                SetVisible(_legend, false);
                SetVisible(_youLine, false);
                return;
            }

            RoomPlan room = null;
            if (_position != null) _rooms?.TryGetValue(_position.RoomId ?? string.Empty, out room);
            // Not placed yet: still show the room, so the user sees the room is being watched.
            if (room == null && _position == null && hasRooms && _rooms.Count == 1) room = _rooms.Values.First();

            var offline = _cachedSince.HasValue;
            var stale = offline || RoomPositionText.IsStale(_position, now);
            _where.text = RoomPositionText.Where(_position, room, stale);
            _detail.text = RoomPositionText.Detail(_position, room, now, offline);
            SetVisible(_plan, room != null);
            SetVisible(_legend, room != null);
            var youStale = RoomPositionText.IsStale(_you, now);
            _plan.Show(room, _position, stale, _you, youStale);
            // The line about the person once the phone is placed, or once it is clear why it never
            // will be: a phone that can't broadcast (Android 11 and older, or no advertiser) gets one
            // plain sentence instead of a dot that never comes.
            var cannotBroadcast = _services.PhoneBeaconId != null && _you == null && _services.Beacons.IsSupported && !_services.Beacons.CanAdvertise;
            var youText = _you != null && _services.PhoneBeaconId != null
                ? RoomPositionText.YouAre(_you, _position, now)
                : cannotBroadcast ? "This phone can't be shown on the map. You can still see where the tool is." : null;
            _youLine.text = youText ?? string.Empty;
            SetVisible(_youLine, !string.IsNullOrEmpty(youText));
        }

        private static void SetVisible(VisualElement element, bool visible) => element.EnableInClassList("gp-hidden", !visible);
    }
}
