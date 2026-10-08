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
    /// Pick a tool, then follow the AR arrows to it. The screen background is transparent
    /// so the AR camera shows through; the arrows themselves are 3D objects in the scene.
    /// Only tools in storage can be picked: the arrows lead to the storage spot, and a tool that
    /// someone has is with them, not there.
    /// </summary>
    public sealed class TrackingScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private readonly VisualTreeAsset _rowLayout;
        private VisualElement _picker, _guidance;
        private Label _toolName, _toolStatus, _toolCondition, _toolLocation, _markerHint, _cue, _signal, _pickerMessage;
        private EquipmentListBinder _binder;
        private IDisposable _watch;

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

            _binder = new EquipmentListBinder(Q<ListView>("picker-list"), _rowLayout, item => StartGuidance(item.Id));
            Q<Button>("stop").clicked += () =>
            {
                EndGuidance();
                ShowPicker();
            };
            TabBar.Bind(Root, Router, ScreenId.Tracking);

            _services.Guidance.CueChanged += OnCue;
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
                    var inStorage = items.Where(EquipmentPolicy.CanTrack).ToList();
                    _binder.Show(inStorage);
                    if (inStorage.Count == 0) ShowPickerMessage("No tools are in storage right now.");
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
                    ShowPicker(item.IsIssued
                        ? $"{item.Name} is with {item.HolderName ?? "someone"}, not in storage."
                        : $"{item.Name} has no storage spot set yet. Ask your admin to add one.");
                    return;
                }

                var location = await _services.Equipment.GetLocationAsync(item.LocationId);
                if (session != _session) return;
                if (location == null)
                {
                    ShowPicker($"{item.Name} has no storage spot set yet. Ask your admin to add one.");
                    return;
                }

                _toolName.text = item.Name;
                Badges.SetStatus(_toolStatus, item.Status);
                Badges.SetCondition(_toolCondition, item.Condition);
                _toolLocation.text = $"{location.Name} · {location.Zone}";
                _cue.text = "Starting camera...";
                _signal.text = string.Empty;
                SetVisible(_markerHint, false);
                SetVisible(_picker, false);
                SetVisible(_guidance, true);

                PrepareCamera?.Invoke(ready =>
                {
                    if (session != _session) return;
                    if (!ready)
                    {
                        _cue.text = "Camera access is needed to guide you. Allow it in Settings.";
                        return;
                    }

                    _cue.text = "Looking for the marker...";
                    SetVisible(_markerHint, !_services.Guidance.HasOrigin);
                    _services.Guidance.Begin(location, item.NfcTagId, item.BeaconId);
                });
            }
            catch (Exception)
            {
                if (session == _session) ShowPicker("Couldn't load that tool. Check your connection.");
            }
        }

        private void EndGuidance()
        {
            _session++;
            _services.Guidance.End();
            ReleaseCamera?.Invoke();
        }

        private void OnCue(GuidanceCue cue, float? distance)
        {
            _cue.text = TextFor(cue, _services.Guidance.HasOrigin);
            _cue.EnableInClassList("gp-cue--reached", cue == GuidanceCue.Reached);
            _signal.text = distance.HasValue ? $"About {distance.Value:0.0} m away" : string.Empty;
        }

        private static string TextFor(GuidanceCue cue, bool hasOrigin) => cue switch
        {
            GuidanceCue.Forward => "Go forward",
            GuidanceCue.Left => "Turn left",
            GuidanceCue.Right => "Turn right",
            GuidanceCue.Backward => "Turn around",
            GuidanceCue.Reached => "You've reached the equipment",
            GuidanceCue.ToolClose => "Tool close. Tap its chip to confirm",
            // No arrow yet: either the marker hasn't been seen, or the phone points at the floor.
            _ => hasOrigin ? "Hold the phone up and look ahead" : "Looking for the marker...",
        };
    }
}
