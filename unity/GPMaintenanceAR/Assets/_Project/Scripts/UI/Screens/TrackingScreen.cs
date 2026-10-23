using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Policies;
using GP.Core.Services;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// Finding a tool, in three steps.
    /// 1. Picker: search the trackable tools; each row shows its beacon's live signal, if heard.
    /// 2. Finder: one tool's details, where the room's receivers place it (a live map, ADR 0006),
    ///    its beacon's real signal as the phone hears it (proximity, estimated distance, dBm), the
    ///    phone's Bluetooth state, and Find with AR. The camera stays off here.
    /// 3. AR guidance (the screen is transparent so the camera shows through). The receivers' live
    ///    position, when there is a good one, gets the AR arrow once the marker is seen, and the
    ///    arrow follows the position as it updates; otherwise a tool in storage gets the arrows to
    ///    its storage spot, and a tool someone has, or one without a spot, is found by its beacon
    ///    alone. Stop AR goes back to the finder.
    /// Nothing is made up: with no reading, the screen says the beacon isn't heard.
    /// </summary>
    public sealed class TrackingScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private readonly VisualTreeAsset _rowLayout;
        private VisualElement _picker, _finder, _guidance;
        private VisualElement _pickerScan, _finderScan, _signalFill;
        private Label _pickerScanText, _finderScanText, _finderName, _finderId, _finderStatus, _finderCondition,
            _finderLocation, _finderGuidance, _finderMessage, _signalProximity, _signalDistance, _signalRssi;
        private TextField _pickerSearch;
        private Button _findAr;
        private System.Collections.Generic.IReadOnlyList<Equipment> _trackable = Array.Empty<Equipment>();
        private bool _rowsDirty;
        private bool _couldScan;

        // The tool the finder shows (kept while AR runs, so Stop AR goes back to it).
        private Equipment _selected;
        private StorageLocation _selectedLocation;
        private int _finderToken;
        private VisualElement _markerWait;
        private Label _toolName, _toolStatus, _toolCondition, _toolLocation, _markerHint, _cue, _signal, _pickerMessage, _meterDistance;
        private VisualElement _meter, _meterFill;
        private EquipmentListBinder _binder;
        private IDisposable _watch;

        // The finder's room card: the receivers' position for the selected tool's beacon, live.
        private VisualElement _roomCard;
        private Label _roomWhere, _roomDetail;
        private RoomPlanView _roomPlan;
        private IDisposable _positionWatch, _roomsWatch;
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

        // The tool being tracked: its beacon, whether we use the beacon alone, and the last AR distance.
        private string _trackedBeaconId;
        private bool _beaconOnly;
        private bool _beaconArrow;
        private bool _guidingToReceivers;
        private GuidanceCue _lastCue = GuidanceCue.None;
        private BeaconSearch _search = BeaconSearch.NeedTurn;
        private float? _arDistance;

        // Bumped whenever the screen hides or guidance stops. Async work started under an older
        // number knows the user has moved on and must not switch the camera on.
        private int _session;

        public TrackingScreen(ScreenServices services, VisualTreeAsset rowLayout)
        {
            _services = services;
            _rowLayout = rowLayout;
        }

        /// <summary>
        /// Set by the app: asks for permissions and turns the AR camera on, then reports whether
        /// it is ready. Guidance only starts once this says yes.
        /// </summary>
        public Action<Action<bool>> PrepareCamera { get; set; }

        /// <summary>Set by the app: turns the AR camera off again.</summary>
        public Action ReleaseCamera { get; set; }

        protected override void Bind()
        {
            _picker = Q<VisualElement>("picker");
            _guidance = Q<VisualElement>("guidance");
            _toolName = Q<Label>("tool-name");
            _toolStatus = Q<Label>("tool-status");
            _toolCondition = Q<Label>("tool-condition");
            _toolLocation = Q<Label>("tool-location");
            _markerHint = Q<Label>("marker-hint");
            _markerWait = Q<VisualElement>("marker-wait");
            // The marker's job done by the person, for a room with no page on the floor.
            Q<Button>("origin-here").clicked += () =>
            {
                UnityEngine.Debug.Log("GP: AR origin set by hand at the front-left corner");
                _services.Guidance.SetOriginHere();
            };
            _cue = Q<Label>("cue");
            _signal = Q<Label>("signal");
            _pickerMessage = Q<Label>("picker-message");
            _meter = Q<VisualElement>("beacon-meter");
            _meterDistance = Q<Label>("meter-distance");
            _meterFill = Q<VisualElement>("meter-fill");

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
            _findAr = Q<Button>("find-ar");
            _roomCard = Q<VisualElement>("finder-room");
            _roomWhere = Q<Label>("room-where");
            _roomDetail = Q<Label>("room-detail");
            _roomPlan = new RoomPlanView();
            Q<VisualElement>("room-plan-slot").Add(_roomPlan);

            _binder = new EquipmentListBinder(Q<ListView>("picker-list"), _rowLayout, item => OpenFinder(item.Id), PickerSignal);
            _pickerSearch.RegisterValueChangedCallback(_ => ShowTrackable());
            _findAr.clicked += () =>
            {
                if (_selected != null) StartGuidance(_selected.Id);
            };
            Q<Button>("stop-finder").clicked += () =>
            {
                _selected = null;
                ShowPicker();
            };
            // Stop AR: camera off, back to the finder (or the picker if the tool is gone).
            Q<Button>("stop").clicked += () =>
            {
                EndGuidance();
                if (_selected != null) ShowFinder();
                else ShowPicker();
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
                else if (_guidingToReceivers)
                {
                    _toolLocation.text = ReceiverModeText();
                }
                _rowsDirty = false;
                _couldScan = canScan;
            }).Every(500);
            TabBar.Bind(Root, Router, ScreenId.Tracking);

            _services.Guidance.CueChanged += OnCue;
            _services.Nearby.Changed += OnBeaconReading;
            _services.Guidance.BeaconSearchChanged += OnBeaconSearch;
            _services.Guidance.OriginChanged += hasOrigin => SetVisible(_markerHint, !hasOrigin);
        }

        public override void OnShow(object argument)
        {
            // "Find with AR" on a tool's page already chose AR, so go straight to it.
            if (argument is string equipmentId) StartGuidance(equipmentId);
            else ShowPicker();
        }

        // The phone's Back button steps back inside the screen first: AR to the finder, the finder to
        // the picker, the same as the Stop buttons. Only the picker leaves the screen.
        public override bool OnBack()
        {
            if (!_guidance.ClassListContains("gp-hidden"))
            {
                EndGuidance();
                if (_selected != null) ShowFinder();
                else ShowPicker();
                return true;
            }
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
            _rooms = null;
            _finderToken++;
            EndGuidance();
        }

        private void ShowPicker(string message = null)
        {
            _finderToken++;
            if (_selected == null) StopPositionWatch();
            SetCameraBackground(false);
            SetVisible(_picker, true);
            SetVisible(_finder, false);
            SetVisible(_guidance, false);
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
                            // Removed while the finder showed it: its old details and Find with AR would
                            // lead to a tool that is no longer in the inventory.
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
            SetCameraBackground(false);
            SetVisible(_picker, false);
            SetVisible(_guidance, false);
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

            SetVisible(_findAr, EquipmentPolicy.CanTrack(item));
            _finderGuidance.text = FinderGuidanceText(item);
            UpdateFinderSignal();
            WatchPosition(item.BeaconId);
        }

        // What Find with AR will do for this tool, in the order StartGuidance chooses.
        private string FinderGuidanceText(Equipment item)
        {
            if (!EquipmentPolicy.CanTrack(item))
                return "This tool has no beacon and no storage spot, so it can't be found with AR. Ask your admin to add one.";
            if (TryReceiverTarget(out _, out _, out _))
                return "Find with AR turns the camera on: point it at the marker on the floor in the room's front-left corner, then follow the arrow to where the receivers place the tool.";
            if (_selectedLocation != null && !item.IsIssued)
                return "Find with AR turns the camera on: point it at the marker by the storage door, then follow the arrows to the shelf.";
            return "Find with AR turns the camera on and points an arrow to where the beacon's signal comes from. Hold the phone up and turn slowly once all the way round.";
        }

        // ---------- where the receivers place it ----------

        // The receivers' spot in marker metres, when it is good enough to walk to (ReceiverTarget).
        private bool TryReceiverTarget(out float markerX, out float markerZ, out RoomPlan room)
        {
            markerX = markerZ = 0f;
            room = null;
            if (_position == null || _rooms == null || !_rooms.TryGetValue(_position.RoomId ?? string.Empty, out room)) return false;
            return ReceiverTarget.TryGet(_position, room, DateTime.UtcNow, out markerX, out markerZ);
        }

        // Why the receivers' fix isn't being followed, for the log and the guidance panel.
        private string ReceiverFallbackReason()
        {
            if (_positionBeaconId == null) return "the tool has no beacon";
            if (_services.Positions == null) return "no positions source";
            if (!_positionLoaded || _rooms == null) return "no answer from Firestore within 2 s";
            if (_position == null) return "the receivers have never placed this tool";
            if (_rooms.Count == 0 || !_rooms.ContainsKey(_position.RoomId ?? string.Empty)) return $"no plan for room '{_position.RoomId}'";
            if (RoomPositionText.IsStale(_position, DateTime.UtcNow)) return $"the fix is stale ({RoomPositionText.Ago(_position.At, DateTime.UtcNow)})";
            if (_position.Confidence < RoomPositionText.RoughlyFrom) return $"the fix is too vague (confidence {_position.Confidence:0.00})";
            return "unknown";
        }

        // What the guidance panel says about the receivers when the beacon leads instead of them.
        private string ReceiverFallbackNote()
        {
            if (_position == null || _rooms == null) return null;
            var now = DateTime.UtcNow;
            if (RoomPositionText.IsStale(_position, now)) return $"the receivers last placed it {RoomPositionText.Ago(_position.At, now)}";
            if (_position.Confidence < RoomPositionText.RoughlyFrom) return "the receivers aren't sure where it is";
            return null;
        }

        // The arrow follows the receivers' dot while guiding to it. A fix gone stale or vague keeps
        // the last spot: the tool is most likely still there. And a walk that started on the
        // phone's own search or the stored shelf, because the receivers had nothing usable then,
        // moves over to the receivers as soon as they do: the switch is what the boards are for.
        private void RetargetArrow()
        {
            if (_guidingToReceivers)
            {
                if (TryReceiverTarget(out var x, out var z, out _)) _services.Guidance.MoveTarget(x, z);
                return;
            }
            if (_guidance.ClassListContains("gp-hidden") || _selected == null || !TryReceiverTarget(out var mx, out var mz, out var room)) return;
            UnityEngine.Debug.Log($"GP: AR target now from the receivers: ({mx:0.00},{mz:0.00}) in {room.Name}");
            _beaconOnly = false;
            _beaconArrow = false;
            _guidingToReceivers = true;
            _lastCue = GuidanceCue.None;
            _arDistance = null;
            SetVisible(_meter, false);
            _toolLocation.text = ReceiverModeText();
            _markerHint.text = "Point the camera at the marker on the floor in the room's front-left corner.";
            SetVisible(_markerHint, !_services.Guidance.HasOrigin);
            if (!_services.Guidance.HasOrigin) SetCue("Looking for the marker...");
            _services.Guidance.BeginAtPosition(mx, mz, _selected.BeaconId);
        }

        // The AR panel's line while the receivers lead: "Receivers lead · Workshop · Sure · 3 s ago",
        // or that the last fix is being kept while a fresh one is awaited.
        private string ReceiverModeText()
        {
            var now = DateTime.UtcNow;
            RoomPlan room = null;
            if (_position != null) _rooms?.TryGetValue(_position.RoomId ?? string.Empty, out room);
            if (_position == null) return "Receivers lead · waiting for a fix";
            var name = room?.Name ?? _position.RoomId ?? "the room";
            if (RoomPositionText.IsStale(_position, now) || _position.Confidence < RoomPositionText.RoughlyFrom)
                return $"Receivers lead · keeping the last spot ({RoomPositionText.Ago(_position.At, now)}, {RoomPositionText.ConfidenceWord(_position.Confidence).ToLowerInvariant()})";
            return $"Receivers lead · {name} · {RoomPositionText.ConfidenceWord(_position.Confidence)} · {RoomPositionText.Ago(_position.At, now)}";
        }

        // Positions arrive on their own time; AR started from a tool's page may be first. Short wait.
        private async Task WaitForPositionAsync(TimeSpan atMost)
        {
            if (_services.Positions == null || _positionBeaconId == null) return;
            var until = DateTime.UtcNow + atMost;
            while ((!_positionLoaded || _rooms == null) && DateTime.UtcNow < until) await Task.Delay(100);
        }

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
                        RetargetArrow();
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
            _roomPlan.Show(room, _position, stale);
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

        private async void StartGuidance(string equipmentId)
        {
            EndGuidance();
            var session = _session;

            try
            {
                var item = await _services.Equipment.GetAsync(equipmentId);
                if (session != _session) return;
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
                _selected = item;
                SetCameraBackground(true);
                SetVisible(_finder, false);

                var location = EquipmentPolicy.CanGuideWithArrows(item)
                    ? await _services.Equipment.GetLocationAsync(item.LocationId)
                    : null;
                if (session != _session) return;
                _selectedLocation = location;

                _toolName.text = item.Name;
                Badges.SetStatus(_toolStatus, item);
                Badges.SetCondition(_toolCondition, item.Condition);
                _trackedBeaconId = item.BeaconId;
                _arDistance = null;

                // The receivers' live fix comes first: it is where the tool is, not where it should
                // be. From a tool's page their answer may still be on its way, so give it a moment.
                SetCue("Finding the tool...");
                _signal.text = string.Empty;
                SetVisible(_markerHint, false);
                SetVisible(_picker, false);
                SetVisible(_guidance, true);
                WatchPosition(item.BeaconId);
                await WaitForPositionAsync(TimeSpan.FromSeconds(2));
                if (session != _session) return;
                if (TryReceiverTarget(out var markerX, out var markerZ, out var room))
                {
                    UnityEngine.Debug.Log($"GP: AR target from the receivers: ({markerX:0.00},{markerZ:0.00}) in {room.Name}");
                    StartAtReceivers(item, room, markerX, markerZ, session);
                    return;
                }
                // In the phone's log, so a walk that fell back can be explained afterwards.
                UnityEngine.Debug.Log("GP: AR target not from the receivers: " + ReceiverFallbackReason());

                if (location == null)
                {
                    if (string.IsNullOrEmpty(item.BeaconId))
                    {
                        ShowPicker($"{item.Name} has no storage spot set yet. Ask your admin to add one.");
                        return;
                    }
                    StartBeaconOnly(item, session);
                    return;
                }

                _toolLocation.text = $"{location.Name} · {location.Zone}";
                SetCue("Starting camera...");
                _signal.text = string.Empty;
                _markerHint.text = "Point the camera at the marker by the storage door.";
                SetVisible(_markerHint, false);
                SetVisible(_picker, false);
                SetVisible(_guidance, true);

                PrepareCamera?.Invoke(ready =>
                {
                    if (session != _session) return;
                    if (!ready)
                    {
                        SetCue("Camera access is needed to guide you. Allow it in Settings.");
                        return;
                    }

                    SetCue("Looking for the marker...");
                    SetVisible(_markerHint, !_services.Guidance.HasOrigin);
                    _services.Guidance.Begin(location, item.BeaconId);
                });
            }
            catch (Exception)
            {
                if (session == _session) ShowPicker("Couldn't load that tool. Check your connection.");
            }
        }

        // The AR arrow to the receivers' spot, lined up through the marker on the room's floor
        // (ADR 0006). The spot moves with the receivers' updates (RetargetArrow).
        private void StartAtReceivers(Equipment item, RoomPlan room, float markerX, float markerZ, int session)
        {
            _guidingToReceivers = true;
            _toolLocation.text = ReceiverModeText();
            SetCue("Starting camera...");
            _signal.text = string.Empty;
            _markerHint.text = "Point the camera at the marker on the floor in the room's front-left corner.";
            SetVisible(_markerHint, false);
            SetVisible(_picker, false);
            SetVisible(_guidance, true);

            PrepareCamera?.Invoke(ready =>
            {
                if (session != _session) return;
                if (!ready)
                {
                    SetCue("Camera access is needed to guide you. Allow it in Settings.");
                    return;
                }

                SetCue("Looking for the marker...");
                SetVisible(_markerHint, !_services.Guidance.HasOrigin);
                _services.Guidance.BeginAtPosition(markerX, markerZ, item.BeaconId);
            });
        }

        // No arrows: the tool isn't on its shelf, so only its beacon can lead to it. The camera still
        // shows behind the signal meter, so the user sees where they are walking.
        private void StartBeaconOnly(Equipment item, int session)
        {
            _beaconOnly = true;
            var note = ReceiverFallbackNote();
            _toolLocation.text = note != null
                ? "Signal leads · " + note
                : item.IsIssued
                    ? $"With {item.HolderName ?? "someone"} · found by its beacon"
                    : "No storage spot set · found by its beacon";
            SetVisible(_markerHint, false);
            SetVisible(_picker, false);
            SetVisible(_guidance, true);
            SetVisible(_meter, true);
            OnBeaconReading();

            PrepareCamera?.Invoke(ready =>
            {
                if (session != _session) return;
                if (!ready)
                {
                    // Without the camera there is nothing behind the screen and no arrow: black
                    // background, and the signal meter alone leads the way.
                    SetCameraBackground(false);
                    return;
                }

                // With the camera, an AR arrow points where the beacon readings put the tool.
                _beaconArrow = true;
                SetVisible(_meter, false);
                _services.Guidance.BeginBeaconOnly(item.BeaconId);
            });
        }

        private void SetCameraBackground(bool showCamera) =>
            Root.Q<VisualElement>("tracking")?.EnableInClassList("gp-screen--transparent", showCamera);

        private void EndGuidance()
        {
            _session++;
            _beaconOnly = false;
            _beaconArrow = false;
            _guidingToReceivers = false;
            _lastCue = GuidanceCue.None;
            SetCameraBackground(true);
            SetVisible(_meter, false);
            _trackedBeaconId = null;
            _arDistance = null;
            _cue.EnableInClassList("gp-cue--reached", false);
            _services.Guidance.End();
            ReleaseCamera?.Invoke();
        }

        private void OnCue(GuidanceCue cue, float? distance)
        {
            if (_beaconOnly && !_beaconArrow) return;
            _lastCue = cue;
            SetCue(_beaconArrow && cue == GuidanceCue.None ? SearchText(_search) : TextFor(cue, _services.Guidance.HasOrigin));
            _cue.EnableInClassList("gp-cue--reached", cue == GuidanceCue.Reached);
            _arDistance = distance;
            ShowDistance();
        }

        private void OnBeaconSearch(BeaconSearch search)
        {
            _search = search;
            if (_beaconArrow && _lastCue == GuidanceCue.None) SetCue(SearchText(search));
        }

        // Shown until the readings from a few spots are enough to point the arrow.
        private static string SearchText(BeaconSearch search) => search switch
        {
            BeaconSearch.Found => "Hold the phone up and look ahead",
            BeaconSearch.Located => "Tool located. Follow the arrow",
            BeaconSearch.WrongWay => "The signal got weaker. Stop and turn slowly once all the way round",
            BeaconSearch.TooWeak => "Signal too weak to aim from here. Walk 4 m in any direction, then turn once more",
            _ => "Hold the phone in front of you and turn slowly once all the way round",
        };

        private void OnBeaconReading()
        {
            _rowsDirty = true;
            if (!_finder.ClassListContains("gp-hidden")) UpdateFinderSignal();
            if (string.IsNullOrEmpty(_trackedBeaconId)) return;
            if (_beaconOnly && !_beaconArrow)
            {
                var reading = _services.Nearby.ReadingOf(_trackedBeaconId);
                var proximity = reading?.Proximity ?? BeaconProximity.Unknown;
                SetCue(BeaconOnlyText(proximity));
                _cue.EnableInClassList("gp-cue--reached", proximity == BeaconProximity.Immediate);
                _meterDistance.text = BeaconText.Meter(reading);
                var strength = reading.HasValue ? BeaconDistance.Strength(reading.Value.SmoothedRssi) : 0f;
                _meterFill.style.width = Length.Percent(strength * 100f);
            }
            ShowDistance();
        }

        // The AR distance when there is one (it is the more exact), otherwise the beacon's estimate.
        private void ShowDistance()
        {
            if (_arDistance.HasValue) _signal.text = $"About {_arDistance.Value:0.0} m away";
            else if (!string.IsNullOrEmpty(_trackedBeaconId)) _signal.text = BeaconText.Distance(_services.Nearby.ReadingOf(_trackedBeaconId));
            else _signal.text = string.Empty;
        }

        // Long sentences get a smaller size so they wrap inside the box instead of running off it.
        private void SetCue(string text)
        {
            _cue.text = text;
            _cue.EnableInClassList("gp-cue--long", text != null && text.Length > LongCue);
        }

        private const int LongCue = 18;

        private static string BeaconOnlyText(BeaconProximity proximity) => proximity switch
        {
            BeaconProximity.Immediate => "You've reached the equipment",
            BeaconProximity.Close => "Tool close. Hold your phone next to it to confirm",
            BeaconProximity.Near => "Getting closer",
            BeaconProximity.Far => "Far away. Walk around and watch the distance",
            _ => "Looking for the tool's beacon. Walk around slowly",
        };

        private static string TextFor(GuidanceCue cue, bool hasOrigin) => cue switch
        {
            GuidanceCue.Forward => "Go forward",
            GuidanceCue.Left => "Turn left",
            GuidanceCue.Right => "Turn right",
            GuidanceCue.Backward => "Turn around",
            GuidanceCue.Reached => "You've reached the equipment",
            GuidanceCue.ToolClose => "Tool close. Hold your phone next to it to confirm",
            // No arrow yet: either the marker hasn't been seen, or the phone points at the floor.
            _ => hasOrigin ? "Hold the phone up and look ahead" : "Looking for the marker...",
        };
    }
}
