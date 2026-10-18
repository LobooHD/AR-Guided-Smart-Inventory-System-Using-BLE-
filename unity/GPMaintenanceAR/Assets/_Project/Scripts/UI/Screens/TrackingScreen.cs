using System;
using System.Linq;
using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Policies;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// Pick a tool, then follow it. A tool in storage gets the AR arrows to its storage spot (the
    /// screen background is transparent so the camera shows through). A tool someone has, or one
    /// without a spot, is found by its beacon alone: how near it is and a rough distance. The
    /// beacon also gives the distance in AR mode while the marker hasn't been seen.
    /// </summary>
    public sealed class TrackingScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private readonly VisualTreeAsset _rowLayout;
        private VisualElement _picker, _guidance;
        private Label _toolName, _toolStatus, _toolCondition, _toolLocation, _markerHint, _cue, _signal, _pickerMessage, _meterDistance;
        private VisualElement _meter, _meterFill;
        private EquipmentListBinder _binder;
        private IDisposable _watch;

        // The tool being tracked: its beacon, whether we use the beacon alone, and the last AR distance.
        private string _trackedBeaconId;
        private bool _beaconOnly;
        private bool _beaconArrow;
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
            _cue = Q<Label>("cue");
            _signal = Q<Label>("signal");
            _pickerMessage = Q<Label>("picker-message");
            _meter = Q<VisualElement>("beacon-meter");
            _meterDistance = Q<Label>("meter-distance");
            _meterFill = Q<VisualElement>("meter-fill");

            _binder = new EquipmentListBinder(Q<ListView>("picker-list"), _rowLayout, item => StartGuidance(item.Id));
            Q<Button>("stop").clicked += () =>
            {
                EndGuidance();
                ShowPicker();
            };
            TabBar.Bind(Root, Router, ScreenId.Tracking);

            _services.Guidance.CueChanged += OnCue;
            _services.Nearby.Changed += OnBeaconReading;
            _services.Guidance.BeaconSearchChanged += OnBeaconSearch;
            _services.Guidance.OriginChanged += hasOrigin => SetVisible(_markerHint, !hasOrigin);
        }

        public override void OnShow(object argument)
        {
            if (argument is string equipmentId) StartGuidance(equipmentId);
            else ShowPicker();
        }

        public override void OnHide()
        {
            _watch?.Dispose();
            _watch = null;
            EndGuidance();
        }

        private void ShowPicker(string message = null)
        {
            SetVisible(_picker, true);
            SetVisible(_guidance, false);
            ShowPickerMessage(message);
            _watch ??= _services.Equipment.WatchAll(
                items =>
                {
                    var trackable = items.Where(EquipmentPolicy.CanTrack).ToList();
                    _binder.Show(trackable);
                    if (trackable.Count == 0) ShowPickerMessage("No tools can be tracked yet. Tools need a beacon or a storage spot.");
                },
                _ => ShowPickerMessage("Couldn't load equipment. Check your connection."));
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

                var location = EquipmentPolicy.CanGuideWithArrows(item)
                    ? await _services.Equipment.GetLocationAsync(item.LocationId)
                    : null;
                if (session != _session) return;

                _toolName.text = item.Name;
                Badges.SetStatus(_toolStatus, item.Status);
                Badges.SetCondition(_toolCondition, item.Condition);
                _trackedBeaconId = item.BeaconId;
                _arDistance = null;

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

        // No arrows: the tool isn't on its shelf, so only its beacon can lead to it. The camera still
        // shows behind the signal meter, so the user sees where they are walking.
        private void StartBeaconOnly(Equipment item, int session)
        {
            _beaconOnly = true;
            _toolLocation.text = item.IsIssued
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
            BeaconSearch.WrongWay => "The signal got weaker. Stop and turn slowly once all the way round",
            BeaconSearch.TooWeak => "Too far away to aim. Walk to where the tool might be, then turn slowly once more",
            _ => "Hold the phone in front of you and turn slowly once all the way round",
        };

        private void OnBeaconReading()
        {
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
