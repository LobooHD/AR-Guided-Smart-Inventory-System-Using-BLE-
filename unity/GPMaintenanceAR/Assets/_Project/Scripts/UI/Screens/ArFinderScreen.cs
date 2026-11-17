using GP.Core.Ar;
using GP.Core.Services;
using GP.UI.Components;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// Finding one tool through the camera (ADR 0008): the camera picture with the pin and the
    /// arrow drawn in it, and over it what to do in words, how strongly the phone hears the tool,
    /// and the way back to the room map. The screen decides nothing: it starts the search, reads
    /// what to show ten times a second and words it with <see cref="ArFinderText"/>.
    /// </summary>
    public sealed class ArFinderScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private Label _tool, _headline, _detail, _side, _signalText;
        private VisualElement _progress, _progressFill, _signalFill;
        private Button _openTool;
        private ArFinderTarget _target;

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
            Q<Button>("ar-back").clicked += () => Router.GoBack();
            Root.schedule.Execute(() =>
            {
                if (Router.Current == ScreenId.ArFinder) Refresh();
            }).Every(100);
        }

        public override void OnShow(object argument)
        {
            _target = argument as ArFinderTarget;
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

        private void Refresh()
        {
            var state = _services.ArFinder.State;
            SetVisible(_openTool, state.Status == ArFinderStatus.Found);
            _headline.text = ArFinderText.Headline(state);
            _headline.EnableInClassList("gp-ar-headline--reached", state.Status == ArFinderStatus.Found);
            _detail.text = ArFinderText.Detail(state);

            var liningUp = state.Status == ArFinderStatus.LiningUp && state.Issue == ArFinderIssue.Walk;
            SetVisible(_progress, liningUp);
            if (liningUp) _progressFill.style.width = Length.Percent((float)state.Progress * 100f);

            var side = ArFinderText.SideHint(state);
            SetVisible(_side, side != null);
            if (side != null) _side.text = side;

            var reading = state.Heard && _target != null ? _services.Nearby.ReadingOf(_target.BeaconId) : null;
            // "Not heard" would be untrue of a phone that isn't listening at all.
            _signalText.text = reading.HasValue ? BeaconText.Short(reading.Value)
                : ScanState.CanScan(_services.Beacons) ? "Not heard" : "Bluetooth or location is off";
            _signalFill.style.width = Length.Percent(state.Heard ? (float)state.Signal * 100f : 0f);
        }
    }
}
