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
    /// 1. Picker: search the tools that can be found; each row shows how near the tool is right now.
    /// 2. Finder: one tool, where the room's receivers place it (a live map of the room with the
    ///    tool's dot and, when the receivers place the phone too, the person's, ADR 0006 and 0007),
    ///    and how close the phone itself is to the tool's tag (a word, a rough distance and a bar)
    ///    for the last metre. From here "Find with camera" opens the camera view (ADR 0008) on the
    ///    same tool.
    /// Nothing is made up: with no reading, the screen says the tool isn't nearby; with no fix
    /// from the receivers, it says so. The words on screen never mention beacons, receivers or
    /// signal strength; those are in <see cref="TrackingText"/> and GP.Core's RoomPositionText.
    /// </summary>
    public sealed class TrackingScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private readonly VisualTreeAsset _rowLayout;
        private VisualElement _pickerPane, _finder;
        private VisualElement _finderScan, _signalCard, _signalFill;
        private Label _finderScanText, _finderName, _finderStatus, _finderCondition,
            _finderLocation, _finderGuidance, _signalProximity, _signalDistance, _signalHint;
        private Button _findWithCamera;
        private BluetoothAccessButton _finderAllow;
        private bool _rowsDirty;
        private bool _couldScan;

        // The first step: the list of tools to pick from.
        private TrackingPicker _picker;

        // The tool the finder shows.
        private Equipment _selected;
        private StorageLocation _selectedLocation;
        private int _finderToken;

        // The finder's "Where it is" card: where the receivers place the selected tool, live.
        private FinderRoomCard _roomCard;

        private const string Removed = "That tool isn't on the list any more.";

        public TrackingScreen(ScreenServices services, VisualTreeAsset rowLayout)
        {
            _services = services;
            _rowLayout = rowLayout;
        }

        protected override void Bind()
        {
            _pickerPane = Q<VisualElement>("picker");
            _picker = new TrackingPicker(Root, _services, _rowLayout, item => OpenFinder(item.Id, item.Name), OnInventory, () => ShowPicker());
            _finderAllow = new BluetoothAccessButton(Q<Button>("finder-allow-bluetooth"), _services);
            _finder = Q<VisualElement>("finder");
            _finderScan = Q<VisualElement>("finder-scan");
            _finderScanText = Q<Label>("finder-scan-text");
            _finderName = Q<Label>("finder-name");
            _finderStatus = Q<Label>("finder-status");
            _finderCondition = Q<Label>("finder-condition");
            _finderLocation = Q<Label>("finder-location");
            _finderGuidance = Q<Label>("finder-guidance");
            _signalCard = Q<VisualElement>("finder-signal");
            _signalProximity = Q<Label>("signal-proximity");
            _signalDistance = Q<Label>("signal-distance");
            _signalHint = Q<Label>("signal-hint");
            _signalFill = Q<VisualElement>("signal-fill");
            _roomCard = new FinderRoomCard(Root, _services, ShowRoomPosition);

            _findWithCamera = Q<Button>("find-with-camera");
            _findWithCamera.clicked += OpenCameraView;
            Q<Button>("stop-finder").clicked += () =>
            {
                _selected = null;
                ShowPicker();
            };
            // Readings arrive several times a second; redraw the picker rows at most twice a second.
            // The scan line is checked every time too: Bluetooth and Location can be switched off and on
            // from the quick settings with no reading to say so.
            Root.schedule.Execute(() =>
            {
                if (Router.Current != ScreenId.Tracking) return;
                var canScan = ScanState.CanScan(_services.Beacons);
                if (!_pickerPane.ClassListContains("gp-hidden"))
                {
                    if (_rowsDirty || canScan != _couldScan) _picker.RefreshRows();
                    _picker.ShowScanState();
                }
                else if (!_finder.ClassListContains("gp-hidden"))
                {
                    if (canScan != _couldScan) UpdateFinderSignal();
                    // "20 seconds ago" keeps counting, and a position turns stale with no new write to say so.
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
        // same as "Pick another tool". Only the picker leaves the screen.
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
            _picker.Stop();
            _roomCard.StopAll();
            _finderToken++;
        }

        private void ShowPicker(string message = null)
        {
            _finderToken++;
            if (_selected == null) _roomCard.StopTool();
            SetVisible(_pickerPane, true);
            SetVisible(_finder, false);
            _picker.Open(message);
        }

        // Keeps the finder's tool up to date (returned, damaged, renamed...).
        private void OnInventory(IReadOnlyList<Equipment> items)
        {
            if (_selected == null) return;
            var fresh = items.FirstOrDefault(i => i.Id == _selected.Id);
            var inFinder = !_finder.ClassListContains("gp-hidden");
            if (fresh == null)
            {
                // Removed while the finder showed it: its old details would describe a tool that
                // is no longer on the list.
                _selected = null;
                if (inFinder) ShowPicker(Removed);
                return;
            }
            _selected = fresh;
            if (inFinder) ShowFinderDetails();
        }

        // ---------- the finder ----------

        private async void OpenFinder(string equipmentId, string name = null)
        {
            var token = ++_finderToken;
            // Said straight away: on a slow connection the tap would otherwise seem ignored.
            _picker.ShowMessage(name == null ? "Opening…" : $"Opening {name}…");
            try
            {
                var item = await _services.Equipment.GetAsync(equipmentId);
                if (token != _finderToken) return;
                if (item == null)
                {
                    ShowPicker(Removed);
                    return;
                }
                if (!EquipmentPolicy.CanTrack(item))
                {
                    ShowPicker($"{item.Name} can't be found yet. Ask your admin to set it up.");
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
                if (token == _finderToken) ShowPicker("We couldn't open that tool. Check the phone's internet, then pick it again.");
            }
        }

        private void ShowFinder()
        {
            SetVisible(_pickerPane, false);
            SetVisible(_finder, true);
            ShowFinderDetails();
        }

        private void ShowFinderDetails()
        {
            var item = _selected;
            if (item == null) return;
            _finderName.text = item.Name;
            Badges.SetPrimary(_finderStatus, item);
            Badges.SetDamagedWhileOut(_finderCondition, item);
            _finderLocation.text = item.IsIssued
                ? $"With {(string.IsNullOrEmpty(item.HolderName) ? "someone" : item.HolderName)}"
                : _selectedLocation != null ? $"Kept at {ToolText.Place(_selectedLocation)}" : "No storage place set yet";
            _finderGuidance.text = TrackingText.Guidance(item, _roomCard.HasRooms);
            UpdateFinderSignal();
            _roomCard.Watch(item.BeaconId);
        }

        private void OpenCameraView()
        {
            if (_selected == null || _roomCard.ToolBeaconId == null) return;
            // Back from the camera returns to this tool's map, not to the list the tab opened with.
            Router.UpdateCurrentArgument(_selected.Id);
            Router.Navigate(ScreenId.ArFinder, new ArFinderTarget(_selected.Id, _roomCard.ToolBeaconId, _selected.Name));
        }

        // Whatever depends on where the receivers place things: the room card itself, the camera
        // button and the line that says how to get to the tool.
        private void ShowRoomPosition()
        {
            // The camera view stands on the receivers' places for the tool and for this phone, so
            // it is only offered where there are receivers, for a tool with a tag, on a phone
            // that can run it and that the receivers can follow.
            SetVisible(_findWithCamera, _roomCard.HasRooms && _selected != null && _roomCard.ToolBeaconId != null
                && _services.Beacons.CanAdvertise && _services.ArFinder.Support != ArSupport.Unsupported);
            _roomCard.Draw();
            if (_selected != null && !_finder.ClassListContains("gp-hidden"))
                _finderGuidance.text = TrackingText.Guidance(_selected, _roomCard.HasRooms);
        }

        // How close the phone is to the tool's tag right now. No reading means "not nearby", never a
        // guess. A tool without a tag has no such card at all: an empty meter explains nothing.
        private void UpdateFinderSignal()
        {
            if (_selected == null) return;
            var canScan = ScanState.CanScan(_services.Beacons);
            // This line only shows when something has to be switched on or allowed; the "how close
            // you are" card already says the rest.
            ScanState.Show(_finderScan, _finderScanText, _services.Beacons, _picker.Heard);
            SetVisible(_finderScan, !canScan);
            _finderAllow.Refresh();
            var beaconId = _selected.BeaconId;
            SetVisible(_signalCard, !string.IsNullOrEmpty(beaconId));
            if (string.IsNullOrEmpty(beaconId)) return;
            var reading = canScan ? _services.Nearby.ReadingOf(beaconId) : null;

            var (word, hint, colour) = TrackingText.Signal(_services.Beacons, reading);
            _signalProximity.text = word;
            foreach (var c in TrackingText.ProximityClasses) _signalProximity.EnableInClassList(c, c == colour);
            var distance = BeaconText.Meter(reading);
            _signalDistance.text = distance;
            SetVisible(_signalDistance, distance.Length > 0);
            var strength = reading.HasValue ? BeaconDistance.Strength(reading.Value.SmoothedRssi) : 0f;
            _signalFill.style.width = Length.Percent(strength * 100f);
            _signalHint.text = hint;
        }

        private void OnBeaconReading()
        {
            _rowsDirty = true;
            if (!_finder.ClassListContains("gp-hidden")) UpdateFinderSignal();
        }
    }
}
