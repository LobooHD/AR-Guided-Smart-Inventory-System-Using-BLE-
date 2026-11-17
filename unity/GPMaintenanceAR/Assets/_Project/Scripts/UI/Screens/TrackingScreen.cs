using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Policies;
using GP.Core.Services;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// Finding a tool, in two steps.
    /// 1. Picker: search the trackable tools; each row shows its beacon's live signal, if heard.
    /// 2. Finder: one tool's details, where the room's receivers place it (a live map of the room
    ///    with the tool's dot and, when the receivers place the phone too, the person's, ADR 0006
    ///    and 0007), and its beacon's real signal as the phone hears it (proximity, estimated
    ///    distance, dBm) for the last metre. From here "Find with camera" opens the camera view
    ///    (ADR 0008) on the same tool.
    /// Nothing is made up: with no reading, the screen says the beacon isn't heard; with no fix
    /// from the receivers, it says so.
    /// </summary>
    public sealed class TrackingScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private readonly VisualTreeAsset _rowLayout;
        private VisualElement _picker, _finder;
        private VisualElement _pickerScan, _finderScan, _signalFill;
        private Label _pickerScanText, _finderScanText, _finderName, _finderId, _finderStatus, _finderCondition,
            _finderLocation, _finderGuidance, _finderMessage, _signalProximity, _signalDistance, _signalRssi, _pickerMessage;
        private TextField _pickerSearch;
        private Button _findWithCamera;
        private IReadOnlyList<Equipment> _trackable = Array.Empty<Equipment>();
        private bool _rowsDirty;
        private bool _couldScan;

        // The tool the finder shows.
        private Equipment _selected;
        private StorageLocation _selectedLocation;
        private int _finderToken;
        private EquipmentListBinder _binder;
        private IDisposable _watch;

        // The finder's room card: the receivers' position for the selected tool's beacon, live.
        private VisualElement _roomCard;
        private Label _roomWhere, _roomDetail, _roomYou;
        private RoomPlanView _roomPlan;
        private IDisposable _positionWatch, _roomsWatch, _youWatch;
        // Where the receivers place this phone (it broadcasts as a beacon of its own).
        private ToolPosition _you;
        private string _positionBeaconId;
        private ToolPosition _position;
        private Exception _positionError;
        // Nothing is shown until the first answer, so opening a tool doesn't flash "not placed yet".
        private bool _positionLoaded;
        // When the answers started coming from the phone's cache. Firestore gives the cached copy
        // first even online, so the card only says "offline" once that has lasted a few seconds.
        private DateTime? _cachedSince;
        private static readonly TimeSpan OfflineAfter = TimeSpan.FromSeconds(3);
        private IReadOnlyDictionary<string, RoomPlan> _rooms;

        public TrackingScreen(ScreenServices services, VisualTreeAsset rowLayout)
        {
            _services = services;
            _rowLayout = rowLayout;
        }

        protected override void Bind()
        {
            _picker = Q<VisualElement>("picker");
            _pickerMessage = Q<Label>("picker-message");
            _finder = Q<VisualElement>("finder");
            _pickerScan = Q<VisualElement>("picker-scan");
            _pickerScanText = Q<Label>("picker-scan-text");
            _pickerSearch = Q<TextField>("picker-search");
            _finderScan = Q<VisualElement>("finder-scan");
            _finderScanText = Q<Label>("finder-scan-text");
            _finderName = Q<Label>("finder-name");
            _finderId = Q<Label>("finder-id");
            _finderStatus = Q<Label>("finder-status");
            _finderCondition = Q<Label>("finder-condition");
            _finderLocation = Q<Label>("finder-location");
            _finderGuidance = Q<Label>("finder-guidance");
            _finderMessage = Q<Label>("finder-message");
            _signalProximity = Q<Label>("signal-proximity");
            _signalDistance = Q<Label>("signal-distance");
            _signalRssi = Q<Label>("signal-rssi");
            _signalFill = Q<VisualElement>("signal-fill");
            _roomCard = Q<VisualElement>("finder-room");
            _roomWhere = Q<Label>("room-where");
            _roomDetail = Q<Label>("room-detail");
            _roomYou = Q<Label>("room-you");
            _roomPlan = new RoomPlanView();
            Q<VisualElement>("room-plan-slot").Add(_roomPlan);

            _binder = new EquipmentListBinder(Q<ListView>("picker-list"), _rowLayout, item => OpenFinder(item.Id), PickerSignal);
            _pickerSearch.RegisterValueChangedCallback(_ => ShowTrackable());
            _findWithCamera = Q<Button>("find-with-camera");
            _findWithCamera.clicked += OpenCameraView;
            Q<Button>("stop-finder").clicked += () =>
            {
                _selected = null;
                ShowPicker();
            };
            // Beacon readings arrive several times a second; redraw the picker rows at most twice a second.
            // The scan line is checked every time too: Bluetooth and Location can be switched off and on
            // from the quick settings with no reading to say so.
            Root.schedule.Execute(() =>
            {
                if (Router.Current != ScreenId.Tracking) return;
                var canScan = ScanState.CanScan(_services.Beacons);
                if (!_picker.ClassListContains("gp-hidden"))
                {
                    if (_rowsDirty || canScan != _couldScan) _binder.Refresh();
                    ShowScanState(_pickerScan, _pickerScanText);
                }
                else if (!_finder.ClassListContains("gp-hidden"))
                {
                    if (canScan != _couldScan) UpdateFinderSignal();
                    // "20 s ago" keeps counting, and a position turns stale with no new write to say so.
                    ShowRoomPosition();
                }
                _rowsDirty = false;
                _couldScan = canScan;
            }).Every(500);
            TabBar.Bind(Root, Router, ScreenId.Tracking);

            _services.Nearby.Changed += OnBeaconReading;
        }

        public override void OnShow(object argument)
        {
            // "Find" on a tool's page already chose the tool, so go straight to its finder.
            if (argument is string equipmentId)
            {
                ShowPicker();
                OpenFinder(equipmentId);
            }
            else ShowPicker();
        }

        // The phone's Back button steps back inside the screen first: the finder to the picker, the
        // same as Stop tracking. Only the picker leaves the screen.
        public override bool OnBack()
        {
            if (!_finder.ClassListContains("gp-hidden"))
            {
                _selected = null;
                ShowPicker();
                return true;
            }
            return false;
        }

        public override void OnHide()
        {
            _watch?.Dispose();
            _watch = null;
            StopPositionWatch();
            _roomsWatch?.Dispose();
            _roomsWatch = null;
            _youWatch?.Dispose();
            _youWatch = null;
            _you = null;
            _rooms = null;
            _finderToken++;
        }

        private void ShowPicker(string message = null)
        {
            _finderToken++;
            if (_selected == null) StopPositionWatch();
            SetVisible(_picker, true);
            SetVisible(_finder, false);
            ShowPickerMessage(message);
            ShowScanState(_pickerScan, _pickerScanText);
            _watch ??= _services.Equipment.WatchAll(
                items =>
                {
                    _trackable = items.Where(EquipmentPolicy.CanTrack).OrderBy(i => i.Name).ToList();
                    ShowTrackable();
                    // Keep the finder's tool up to date (returned, damaged, renamed...).
                    if (_selected != null)
                    {
                        var fresh = items.FirstOrDefault(i => i.Id == _selected.Id);
                        var inFinder = !_finder.ClassListContains("gp-hidden");
                        if (fresh == null)
                        {
                            // Removed while the finder showed it: its old details would describe a
                            // tool that is no longer in the inventory.
                            _selected = null;
                            if (inFinder) ShowPicker("That tool was removed from the inventory.");
                            return;
                        }
                        _selected = fresh;
                        if (inFinder) ShowFinderDetails();
                    }
                },
                e => ShowPickerMessage(FailureText.ForLoad(e, "Couldn't load equipment. Check your connection.")));
        }

        private void ShowTrackable()
        {
            var term = _pickerSearch.value ?? string.Empty;
            var shown = _trackable.Where(e => EquipmentSearch.Matches(e, term)).ToList();
            _binder.Show(shown);
            if (_trackable.Count == 0) ShowPickerMessage("No tools can be tracked yet. Tools need a beacon or a storage spot.");
            else if (shown.Count == 0) ShowPickerMessage("No tools match.");
            else if (_pickerMessage.text == "No tools match." || _pickerMessage.text.StartsWith("No tools can be tracked", StringComparison.Ordinal)) ShowPickerMessage(null);
        }

        // The picker's right-hand column: the tool's beacon as heard right now.
        private void PickerSignal(Label label, Equipment item)
        {
            if (string.IsNullOrEmpty(item.BeaconId)) Badges.SetText(label, "No beacon", Badges.Tone.Muted);
            else if (!ScanState.CanScan(_services.Beacons)) Badges.SetText(label, "Beacon", Badges.Tone.Muted);
            else
            {
                var reading = _services.Nearby.ReadingOf(item.BeaconId);
                if (!reading.HasValue) Badges.SetText(label, "Not heard", Badges.Tone.Muted);
                else Badges.SetText(label, BeaconText.Short(reading.Value),
                    reading.Value.Proximity == BeaconProximity.Far ? Badges.Tone.Warning : Badges.Tone.Good);
            }
        }

        private void ShowScanState(VisualElement row, Label text)
        {
            var heard = _services.Nearby.Nearest(int.MaxValue).Count(r => _trackable.Any(t => t.BeaconId == r.BeaconId));
            ScanState.Show(row, text, _services.Beacons, heard);
        }

        // ---------- the finder ----------

        private async void OpenFinder(string equipmentId)
        {
            var token = ++_finderToken;
            ShowFinderMessage(null);
            try
            {
                var item = await _services.Equipment.GetAsync(equipmentId);
                if (token != _finderToken) return;
                if (item == null)
                {
                    ShowPicker("That tool was removed from the inventory.");
                    return;
                }
                if (!EquipmentPolicy.CanTrack(item))
                {
                    ShowPicker($"{item.Name} has no beacon and no storage spot yet. Ask your admin to add one.");
                    return;
                }
                var location = EquipmentPolicy.CanGuideWithArrows(item) ? await _services.Equipment.GetLocationAsync(item.LocationId) : null;
                if (token != _finderToken) return;
                _selected = item;
                _selectedLocation = location;
                ShowFinder();
            }
            catch (Exception)
            {
                if (token == _finderToken) ShowPicker("Couldn't load that tool. Check your connection.");
            }
        }

        private void ShowFinder()
        {
            SetVisible(_picker, false);
            SetVisible(_finder, true);
            ShowFinderDetails();
        }

        private void ShowFinderDetails()
        {
            var item = _selected;
            if (item == null) return;
            _finderName.text = item.Name;
            _finderId.text = string.IsNullOrEmpty(item.SerialNumber) ? item.Id : $"{item.Id} · Serial {item.SerialNumber}";
            Badges.SetStatus(_finderStatus, item);
            Badges.SetCondition(_finderCondition, item.Condition);
            _finderLocation.text = item.IsIssued
                ? $"With {item.HolderName ?? "someone"}"
                : _selectedLocation != null ? $"Stored at {_selectedLocation.Name} · {_selectedLocation.Zone}" : "No storage spot set";
            _finderGuidance.text = FinderGuidanceText(item);
            UpdateFinderSignal();
            WatchPosition(item.BeaconId);
        }

        // How to get to the tool from here, in the order the finder's cards can help.
        private string FinderGuidanceText(Equipment item)
        {
            if (string.IsNullOrEmpty(item.BeaconId))
                return "This tool has no beacon. Its storage spot above is the last word on where it should be.";
            if (_rooms != null && _rooms.Count > 0)
                return "Walk to the dot on the room plan. Close to the tool, the signal meter takes over: hold the phone next to it to confirm.";
            return "Walk towards a stronger signal. Hold the phone next to the tool to confirm it's the one.";
        }

        // ---------- where the receivers place it ----------

        private void WatchPosition(string beaconId)
        {
            var normalized = BeaconId.TryNormalize(beaconId, out var n) ? n : null;
            if (normalized != null && normalized == _positionBeaconId && _positionWatch != null)
            {
                ShowRoomPosition();
                return;
            }
            StopPositionWatch();
            _positionBeaconId = normalized;
            _roomsWatch ??= _services.Positions?.WatchRooms(
                rooms =>
                {
                    _rooms = rooms;
                    ShowRoomPosition();
                },
                _ => { });
            // The phone's own dot. A phone that can't broadcast simply never gets one.
            if (_services.PhoneBeaconId != null)
            {
                _youWatch ??= _services.Positions?.WatchPosition(_services.PhoneBeaconId,
                    (you, _) =>
                    {
                        _you = you;
                        ShowRoomPosition();
                    },
                    _ => { });
            }
            if (normalized != null && _services.Positions != null)
            {
                _positionWatch = _services.Positions.WatchPosition(normalized,
                    (position, fromCache) =>
                    {
                        if (normalized != _positionBeaconId) return;
                        _position = position;
                        _positionError = null;
                        _positionLoaded = true;
                        _cachedSince = fromCache ? _cachedSince ?? DateTime.UtcNow : (DateTime?)null;
                        ShowRoomPosition();
                    },
                    e =>
                    {
                        if (normalized != _positionBeaconId) return;
                        _positionError = e;
                        _positionLoaded = true;
                        ShowRoomPosition();
                    });
            }
            ShowRoomPosition();
        }

        private void OpenCameraView()
        {
            if (_selected == null || _positionBeaconId == null) return;
            // Back from the camera returns to this tool's map, not to the list the tab opened with.
            Router.UpdateCurrentArgument(_selected.Id);
            Router.Navigate(ScreenId.ArFinder, new ArFinderTarget(_selected.Id, _positionBeaconId, _selected.Name));
        }

        private void StopPositionWatch()
        {
            _positionWatch?.Dispose();
            _positionWatch = null;
            _positionBeaconId = null;
            _position = null;
            _positionError = null;
            _positionLoaded = false;
            _cachedSince = null;
        }

        // Shown only where there is something to say: a tool with a beacon, at a site with receivers
        // (a room plan) or that the receivers have placed. Without receivers the card stays away.
        private void ShowRoomPosition()
        {
            var hasRooms = _rooms != null && _rooms.Count > 0;
            // The camera view stands on the receivers' places for the tool and for this phone, so
            // it is only offered where there are receivers, for a tool with a beacon, on a phone
            // that can run it and that the receivers can follow.
            SetVisible(_findWithCamera, hasRooms && _selected != null && _positionBeaconId != null
                && _services.Beacons.CanAdvertise && _services.ArFinder.Support != ArSupport.Unsupported);
            var now = DateTime.UtcNow;
            var settling = _cachedSince.HasValue && now - _cachedSince.Value < OfflineAfter;
            // A failed read alone doesn't show it: where the rules for positions aren't deployed every
            // tool would say "can't read the receivers" at a site that has none.
            var show = _positionBeaconId != null && _positionLoaded && !settling && (hasRooms || _position != null);
            SetVisible(_roomCard, show);
            if (!show) return;

            if (_positionError != null)
            {
                _roomWhere.text = "Location unavailable";
                _roomDetail.text = FailureText.ForLoad(_positionError, "Couldn't load where the room's receivers place this tool. Check your connection.");
                SetVisible(_roomPlan, false);
                return;
            }

            RoomPlan room = null;
            if (_position != null) _rooms?.TryGetValue(_position.RoomId ?? string.Empty, out room);
            // Not placed yet: still show the room, so the user sees the receivers are there and listening.
            if (room == null && _position == null && hasRooms && _rooms.Count == 1) room = _rooms.Values.First();

            var offline = _cachedSince.HasValue;
            var stale = offline || RoomPositionText.IsStale(_position, now);
            _roomWhere.text = RoomPositionText.Where(_position, room, stale);
            _roomDetail.text = RoomPositionText.Detail(_position, room, now, offline);
            SetVisible(_roomPlan, room != null);
            var youStale = RoomPositionText.IsStale(_you, now);
            _roomPlan.Show(room, _position, stale, _you, youStale);
            // The line about the person once the phone is placed, or once it is clear why it never
            // will be: a phone that can't broadcast (Android 11 and older, or no advertiser) gets one
            // plain sentence instead of a dot that never comes.
            var cannotBroadcast = _services.PhoneBeaconId != null && _you == null && _services.Beacons.IsSupported && !_services.Beacons.CanAdvertise;
            SetVisible(_roomYou, (_you != null && _services.PhoneBeaconId != null) || cannotBroadcast);
            if (_you != null) _roomYou.text = RoomPositionText.YouAre(_you, _position, now);
            else if (cannotBroadcast) _roomYou.text = "This phone can't broadcast, so the receivers can't put you on the map.";
            if (_selected != null && !_finder.ClassListContains("gp-hidden")) _finderGuidance.text = FinderGuidanceText(_selected);
        }

        // The tool's beacon as the phone hears it right now. No reading means "not heard", never a guess.
        private void UpdateFinderSignal()
        {
            if (_selected == null) return;
            ShowScanState(_finderScan, _finderScanText);
            var beaconId = _selected.BeaconId;
            BeaconReading? reading = null;
            if (!string.IsNullOrEmpty(beaconId) && ScanState.CanScan(_services.Beacons)) reading = _services.Nearby.ReadingOf(beaconId);

            string proximity, rssi;
            var proximityClass = "gp-prox--far";
            if (string.IsNullOrEmpty(beaconId))
            {
                proximity = "No beacon";
                rssi = "This tool has no beacon, so there's no signal to show.";
            }
            else if (!ScanState.CanScan(_services.Beacons))
            {
                proximity = "Can't read beacons";
                rssi = "Turn on Bluetooth and allow it for Shelfinder to see this tool's signal.";
            }
            else if (!reading.HasValue)
            {
                proximity = "Not heard";
                rssi = "No signal from this tool's beacon right now. It may be out of range: walk around slowly.";
            }
            else
            {
                var r = reading.Value;
                proximity = r.Proximity switch
                {
                    BeaconProximity.Immediate => "Right here",
                    BeaconProximity.Close => "Close",
                    BeaconProximity.Near => "Nearby",
                    _ => "Far",
                };
                proximityClass = r.Proximity switch
                {
                    BeaconProximity.Immediate => "gp-prox--immediate",
                    BeaconProximity.Close => "gp-prox--close",
                    BeaconProximity.Near => "gp-prox--near",
                    _ => "gp-prox--far",
                };
                rssi = $"{r.SmoothedRssi} dBm · distance estimated from signal strength";
            }

            _signalProximity.text = proximity;
            foreach (var c in new[] { "gp-prox--immediate", "gp-prox--close", "gp-prox--near", "gp-prox--far" })
                _signalProximity.EnableInClassList(c, c == proximityClass);
            _signalDistance.text = BeaconText.Meter(reading);
            var strength = reading.HasValue ? BeaconDistance.Strength(reading.Value.SmoothedRssi) : 0f;
            _signalFill.style.width = Length.Percent(strength * 100f);
            _signalRssi.text = rssi;
        }

        private void ShowFinderMessage(string message)
        {
            _finderMessage.text = message ?? string.Empty;
            SetVisible(_finderMessage, !string.IsNullOrEmpty(message));
        }

        private void ShowPickerMessage(string message)
        {
            _pickerMessage.text = message ?? string.Empty;
            SetVisible(_pickerMessage, !string.IsNullOrEmpty(message));
        }

        private void OnBeaconReading()
        {
            _rowsDirty = true;
            if (!_finder.ClassListContains("gp-hidden")) UpdateFinderSignal();
        }
    }
}
