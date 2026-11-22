using GP.Core.Ar;
using GP.Core.Services;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// Finding one tool through the camera (ADR 0008): the camera picture with the pin and the
    /// arrow drawn in it, and over it what to do in words, how close the phone is to the tool,
    /// and the way back to the map. The screen decides nothing: it starts the search, reads
    /// what to show ten times a second and words it with <see cref="ArFinderText"/>. When the
    /// camera isn't allowed it offers the way to allow it, not only the way back.
    /// </summary>
    public sealed class ArFinderScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private Label _tool, _headline, _detail, _side, _signalText;
        private VisualElement _progress, _progressFill, _signalFill;
        private Button _openTool, _allowCamera;
        private ArFinderTarget _target;
        // The person already said no to the camera from this view once, so Android may not ask
        // again: the button then leads to the phone's settings.
        private bool _cameraRefused;

        public ArFinderScreen(ScreenServices services) => _services = services;

        protected override void Bind()
        {
            _tool = Q<Label>("ar-tool");
            _headline = Q<Label>("ar-headline");
            _detail = Q<Label>("ar-detail");
            _side = Q<Label>("ar-side");
            _signalText = Q<Label>("ar-signal-text");
            _progress = Q<VisualElement>("ar-progress");
            _progressFill = Q<VisualElement>("ar-progress-fill");
            _signalFill = Q<VisualElement>("ar-signal-fill");
            _openTool = Q<Button>("ar-open-tool");
            _openTool.clicked += OpenToolPage;
            _allowCamera = Q<Button>("ar-allow-camera");
            _allowCamera.clicked += AllowCamera;
            Q<Button>("ar-back").clicked += () => Router.GoBack();
            Root.schedule.Execute(() =>
            {
                if (Router.Current == ScreenId.ArFinder) Refresh();
            }).Every(100);
        }

        public override void OnShow(object argument)
        {
            _target = argument as ArFinderTarget;
            _cameraRefused = false;
            _tool.text = _target?.Name ?? string.Empty;
            if (_target != null) _services.ArFinder.Begin(_target.BeaconId);
            Refresh();
        }

        // Also how signing out, the Back button and a tool page opened from elsewhere switch the camera off.
        public override void OnHide()
        {
            _services.ArFinder.End();
            _target = null;
        }

        // Holding the phone to a tool opens its page everywhere else in the app; here the view
        // first says the tool is reached and this button is the step on. The page takes the camera
        // view's place, so Back from it lands on the room map, not on the camera again.
        private void OpenToolPage()
        {
            var equipmentId = _target?.EquipmentId;
            if (equipmentId == null || !Router.Back()) return;
            Router.Navigate(ScreenId.EquipmentDetail, equipmentId);
        }

        // Starting the search again asks for the camera again. A second no sends the next tap to the
        // phone's settings; back from there the button asks once more, in case it was allowed.
        private void AllowCamera()
        {
            if (_target == null) return;
            if (_cameraRefused && _services.OpenAppSettings != null)
            {
                _cameraRefused = false;
                _services.OpenAppSettings();
                return;
            }
            _cameraRefused = true;
            _services.ArFinder.Begin(_target.BeaconId);
        }

        private void Refresh()
        {
            var state = _services.ArFinder.State;
            SetVisible(_openTool, state.Status == ArFinderStatus.Found);
            SetVisible(_allowCamera, state.Status == ArFinderStatus.NeedsCamera);
            _allowCamera.text = _cameraRefused && _services.OpenAppSettings != null ? "Open phone settings" : "Allow camera";
            _headline.text = ArFinderText.Headline(state);
            _headline.EnableInClassList("gp-ar-headline--reached", state.Status == ArFinderStatus.Found);
            _detail.text = ArFinderText.Detail(state);

            var liningUp = state.Status == ArFinderStatus.LiningUp && state.Issue == ArFinderIssue.Walk;
            SetVisible(_progress, liningUp);
            if (liningUp) _progressFill.style.width = Length.Percent((float)state.Progress * 100f);

            var side = ArFinderText.SideHint(state);
            SetVisible(_side, side != null);
            if (side != null) _side.text = side;

            // "Not nearby" would be untrue of a phone that isn't listening at all.
            _signalText.text = state.Heard || ScanState.CanScan(_services.Beacons) ? ArFinderText.Signal(state) : WhyNotListening();
            _signalFill.style.width = Length.Percent(state.Heard ? (float)state.Signal * 100f : 0f);
        }

        // What to do about it depends on what is missing; switching Bluetooth on doesn't help a
        // phone that was never allowed to use it.
        private string WhyNotListening()
        {
            var beacons = _services.Beacons;
            if (beacons == null || !beacons.IsSupported) return "This phone can't tell how close you are";
            if (ScanState.NeedsPermission(beacons)) return "Allow Bluetooth on the Find page";
            return "Turn on Bluetooth and Location";
        }
    }
}
