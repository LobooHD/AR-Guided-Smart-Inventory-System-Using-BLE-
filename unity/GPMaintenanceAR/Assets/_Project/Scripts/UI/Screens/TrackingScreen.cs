using System;
using GP.Core.Domain;
using GP.Core.Navigation;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// Pick a tool, then follow the AR arrows to it. The screen background is transparent
    /// so the AR camera shows through; the arrows themselves are 3D objects in the scene.
    /// </summary>
    public sealed class TrackingScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private readonly VisualTreeAsset _rowLayout;
        private VisualElement _picker, _guidance;
        private Label _toolName, _toolStatus, _toolCondition, _toolLocation, _markerHint, _cue, _signal;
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

        private void ShowPicker()
        {
            SetVisible(_picker, true);
            SetVisible(_guidance, false);
            _watch ??= _services.Equipment.WatchAll(items => _binder.Show(items), _ => { });
        }

        private async void StartGuidance(string equipmentId)
        {
            EndGuidance();
            var session = _session;

            try
            {
                var item = await _services.Equipment.GetAsync(equipmentId);
                var location = item == null ? null : await _services.Equipment.GetLocationAsync(item.LocationId);
                if (session != _session) return;
                if (item == null || location == null)
                {
                    ShowPicker();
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
                    _services.Guidance.Begin(location, item.NfcTagId);
                });
            }
            catch (Exception)
            {
                if (session == _session) ShowPicker();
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
            _cue.text = TextFor(cue);
            _cue.EnableInClassList("gp-cue--reached", cue == GuidanceCue.Reached);
            _signal.text = distance.HasValue ? $"About {distance.Value:0.0} m away" : string.Empty;
        }

        private static string TextFor(GuidanceCue cue) => cue switch
        {
            GuidanceCue.Forward => "Go forward",
            GuidanceCue.Left => "Turn left",
            GuidanceCue.Right => "Turn right",
            GuidanceCue.Backward => "Turn around",
            GuidanceCue.Reached => "You've reached the equipment",
            GuidanceCue.ToolClose => "Tool close. Tap its chip to confirm",
            _ => "Looking for the marker...",
        };
    }
}
