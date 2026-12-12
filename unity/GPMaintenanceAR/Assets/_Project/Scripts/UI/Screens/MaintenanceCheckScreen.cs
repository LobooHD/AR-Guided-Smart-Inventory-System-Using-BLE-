using System;
using System.Collections.Generic;
using GP.Core.Domain;
using GP.Core.Services;
using GP.UI.Components;
using UnityEngine;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// The maintenance check (the HoD's workflow): show a tool to the camera, send a photo, and see what
    /// the assistant on the workshop PC made of it, with the tool's maintenance instructions. The label
    /// is a suggestion for a technician; it never changes the tool's condition. Opened from a tool's page.
    /// Two ways to send the photo:
    /// - Photo: the person taps "Take photo".
    /// - Live: the drill detector runs on the phone on every frame and draws a box with its score around
    ///   the tool; once the whole tool is in view and held still, the app sends one photo by itself.
    ///   The detector only says where the tool is; the condition still comes from the workshop PC.
    /// </summary>
    public sealed class MaintenanceCheckScreen : ScreenController
    {
        private const string ToolCaption = "Drill";

        private readonly ScreenServices _services;
        private Label _tool, _hint, _verdict, _explanation, _note, _instructions, _error, _speed;
        private VisualElement _preview, _result, _instructionsCard, _layer;
        private Button _shoot, _again, _photoMode, _liveMode;
        private Image _image;
        private readonly List<VisualElement> _boxes = new List<VisualElement>();

        private WebCamTexture _camera;
        private Texture2D _still;
        private IVisualElementScheduledItem _turner, _liveLoop;
        private IDisposable _watch;
        private string _equipmentId;
        private bool _sending;
        private bool _live;
        private readonly LiveCheckGate _gate = new LiveCheckGate();

        // Bumped every time the screen opens or closes, so a late answer for an earlier visit is dropped.
        private int _token;

        public MaintenanceCheckScreen(ScreenServices services) => _services = services;

        protected override void Bind()
        {
            _tool = Q<Label>("tool");
            _hint = Q<Label>("hint");
            _verdict = Q<Label>("verdict");
            _explanation = Q<Label>("explanation");
            _note = Q<Label>("note");
            _instructions = Q<Label>("instructions");
            _error = Q<Label>("error");
            _preview = Q<VisualElement>("preview");
            _result = Q<VisualElement>("result");
            _instructionsCard = Q<VisualElement>("instructions-card");
            _shoot = Q<Button>("shoot");
            _again = Q<Button>("again");
            _photoMode = Q<Button>("mode-photo");
            _liveMode = Q<Button>("mode-live");

            // A square frame, so the camera picture can be turned without spilling over.
            _image = new Image { scaleMode = ScaleMode.ScaleAndCrop };
            _image.style.flexGrow = 1;
            _preview.Add(_image);
            // The live boxes sit over the picture, in the same square, so 0..1 of the preview is 0..1 here.
            _layer = new VisualElement { pickingMode = PickingMode.Ignore };
            _layer.AddToClassList("gp-live-layer");
            _preview.Add(_layer);
            _speed = new Label { pickingMode = PickingMode.Ignore };
            _speed.AddToClassList("gp-live-speed");
            _layer.Add(_speed);
            _preview.RegisterCallback<GeometryChangedEvent>(e =>
            {
                var side = e.newRect.width;
                if (side > 0 && Mathf.Abs(_preview.resolvedStyle.height - side) > 1) _preview.style.height = side;
            });

            Q<Button>("back").clicked += () =>
            {
                if (!Router.Back()) Router.Navigate(ScreenId.Home, clearHistory: true);
            };
            _shoot.clicked += TakeAndSend;
            _again.clicked += CheckAgain;
            _photoMode.clicked += () => SetMode(false);
            _liveMode.clicked += () => SetMode(true);
        }

        public override async void OnShow(object argument)
        {
            var token = ++_token;
            _equipmentId = argument as string;
            Reset();
            ShowMode();
            if (string.IsNullOrEmpty(_equipmentId))
            {
                ShowError("No tool selected.");
                return;
            }

            _tool.text = "Loading...";
            try
            {
                var item = await _services.Equipment.GetAsync(_equipmentId);
                if (token != _token) return;
                _tool.text = item?.Name ?? _equipmentId;
            }
            catch (Exception)
            {
                if (token == _token) _tool.text = _equipmentId;
            }

            try
            {
                var instructions = await _services.Checks.GetInstructionsAsync(_equipmentId);
                if (token != _token) return;
                _instructions.text = instructions;
                SetVisible(_instructionsCard, !string.IsNullOrWhiteSpace(instructions));
            }
            catch (Exception)
            {
                // The instructions are extra; the check works without them.
            }

            StartOver(token);
        }

        public override void OnHide()
        {
            _token++;
            Reset();
        }

        private void SetMode(bool live)
        {
            if (live == _live) return;
            if (live && !_services.ToolDetector.IsAvailable)
            {
                ShowError(_services.ToolDetector.Unavailable ?? "The live view can't run on this phone.");
                return;
            }
            _live = live;
            ShowMode();
            if (!string.IsNullOrEmpty(_equipmentId)) StartOver(_token);
        }

        private void ShowMode()
        {
            _photoMode.EnableInClassList("gp-button--selected", !_live);
            _liveMode.EnableInClassList("gp-button--selected", _live);
        }

        private void Reset()
        {
            StopCamera();
            _watch?.Dispose();
            _watch = null;
            if (_still != null) UnityEngine.Object.Destroy(_still);
            _still = null;
            _image.image = null;
            _sending = false;
            _gate.Reset();
            ClearBoxes();
            ShowError(null);
            SetVisible(_result, false);
            SetVisible(_again, false);
            SetVisible(_shoot, !_live);
            SetVisible(_hint, true);
            _hint.text = _live
                ? LiveCheckGate.Hint(LiveCheckState.NoTool)
                : "Hold the phone so the whole tool is in view, on a plain surface with good light.";
            _shoot.SetEnabled(false);
        }

        private void StartOver(int token)
        {
            Reset();
            if (token != _token) return;
            _services.RequestCamera(granted =>
            {
                if (token != _token) return;
                if (!granted)
                {
                    ShowError("The camera is needed to check the tool. Allow it in the phone's settings for this app.");
                    return;
                }
                StartCamera(token);
            });
        }

        private void StartCamera(int token)
        {
            var devices = WebCamTexture.devices;
            if (devices.Length == 0)
            {
                ShowError("This phone has no camera the app can use.");
                return;
            }
            var name = devices[0].name;
            foreach (var device in devices)
            {
                if (device.isFrontFacing) continue;
                name = device.name;
                break;
            }
            _camera = new WebCamTexture(name, 1920, 1080, 30);
            _camera.Play();
            _image.image = _camera;
            _shoot.SetEnabled(true);
            // The camera reports how its picture is turned only once frames arrive, and again after a rotation.
            _turner = _image.schedule.Execute(() =>
            {
                if (_camera == null) return;
                var angle = _camera.videoRotationAngle;
                _image.style.rotate = new Rotate(new Angle(angle, AngleUnit.Degree));
                _image.style.scale = new Scale(new Vector3(1, _camera.videoVerticallyMirrored ? -1 : 1, 1));
            }).Every(200);
            // About 30 times a second; a frame is skipped while the detector is still on the last one.
            if (_live) _liveLoop = _image.schedule.Execute(() => LiveTick(token)).Every(33);
        }

        private void StopCamera()
        {
            _turner?.Pause();
            _turner = null;
            _liveLoop?.Pause();
            _liveLoop = null;
            if (_camera != null)
            {
                _camera.Stop();
                UnityEngine.Object.Destroy(_camera);
            }
            _camera = null;
            _image.style.rotate = new Rotate(new Angle(0, AngleUnit.Degree));
            _image.style.scale = new Scale(Vector3.one);
        }

        // ---------- live ----------

        private void LiveTick(int token)
        {
            var detector = _services.ToolDetector;
            if (token != _token || !_live || _camera == null || !_camera.isPlaying || detector.Busy) return;
            detector.Detect(_camera, (boxes, width, height) => OnBoxes(token, boxes, width, height));
        }

        private void OnBoxes(int token, IReadOnlyList<DetectedBox> boxes, int frameWidth, int frameHeight)
        {
            if (token != _token || !_live || _camera == null) return;
            DrawBoxes(boxes, frameWidth, frameHeight);
            _speed.text = $"{Mathf.RoundToInt(_services.ToolDetector.LastMs)} ms";

            DetectedBox? best = boxes.Count > 0 ? boxes[0] : (DetectedBox?)null;
            var state = _gate.Update(best, frameWidth, frameHeight, Time.realtimeSinceStartup);
            if (!_sending) _hint.text = LiveCheckGate.Hint(state);
            if (state == LiveCheckState.Ready && !_sending) SendLive(token);
        }

        private void DrawBoxes(IReadOnlyList<DetectedBox> boxes, int frameWidth, int frameHeight)
        {
            var shown = 0;
            foreach (var box in boxes)
            {
                var view = ToolDetection.ToSquareView(box, frameWidth, frameHeight);
                if (!view.HasValue) continue;
                var element = BoxElement(shown++);
                var v = view.Value;
                element.style.left = Length.Percent(v.X1 * 100);
                element.style.top = Length.Percent(v.Y1 * 100);
                element.style.width = Length.Percent(v.Width * 100);
                element.style.height = Length.Percent(v.Height * 100);
                element.EnableInClassList("gp-live-box--weak", box.Score < _gate.MinScore);
                ((Label)element[0]).text = box.Caption(ToolCaption);
                element.style.display = DisplayStyle.Flex;
            }
            for (var i = shown; i < _boxes.Count; i++) _boxes[i].style.display = DisplayStyle.None;
        }

        private VisualElement BoxElement(int index)
        {
            while (_boxes.Count <= index)
            {
                var element = new VisualElement { pickingMode = PickingMode.Ignore };
                element.AddToClassList("gp-live-box");
                var caption = new Label { pickingMode = PickingMode.Ignore };
                caption.AddToClassList("gp-live-caption");
                element.Add(caption);
                _layer.Insert(0, element);
                _boxes.Add(element);
            }
            return _boxes[index];
        }

        private void ClearBoxes()
        {
            foreach (var element in _boxes) element.style.display = DisplayStyle.None;
            if (_speed != null) _speed.text = string.Empty;
        }

        // One photo for the tool in view. The camera keeps running, so the boxes stay up while the PC checks it.
        private void SendLive(int token)
        {
            var still = PhotoCapture.Still(_camera);
            if (still == null) return;
            var jpeg = PhotoCapture.Jpeg(still, MaintenanceCheck.MaxPhotoBytes);
            UnityEngine.Object.Destroy(still);
            _gate.MarkSent();
            if (jpeg == null)
            {
                ShowError("The photo is too large to send. Tap Check again.");
                SetVisible(_again, true);
                return;
            }
            Submit(token, jpeg);
        }

        // ---------- photo ----------

        private void TakeAndSend()
        {
            if (_sending || _camera == null || !_camera.isPlaying) return;
            var token = _token;
            var still = PhotoCapture.Still(_camera);
            if (still == null)
            {
                ShowError("The camera is still starting. Try again in a moment.");
                return;
            }
            var jpeg = PhotoCapture.Jpeg(still, MaintenanceCheck.MaxPhotoBytes);
            StopCamera();
            _still = still;
            _image.image = still;
            if (jpeg == null)
            {
                ShowError("The photo is too large to send. Try again.");
                SetVisible(_again, true);
                SetVisible(_shoot, false);
                return;
            }
            _shoot.SetEnabled(false);
            SetVisible(_hint, false);
            Submit(token, jpeg);
        }

        private void CheckAgain()
        {
            if (!_live || _camera == null)
            {
                StartOver(_token);
                return;
            }
            // Live: the camera is already running; just allow a new photo for the tool in view.
            _watch?.Dispose();
            _watch = null;
            _gate.Reset();
            ShowError(null);
            SetVisible(_result, false);
            SetVisible(_again, false);
            _hint.text = LiveCheckGate.Hint(LiveCheckState.NoTool);
        }

        private async void Submit(int token, byte[] jpeg)
        {
            _sending = true;
            ShowError(null);
            _watch?.Dispose();
            _watch = null;
            ShowCheck(null);
            if (_live) _hint.text = "Sending the photo...";
            try
            {
                var checkId = await _services.Checks.SubmitAsync(_equipmentId, _services.CurrentUser, jpeg);
                if (token != _token) return;
                _watch = _services.Checks.Watch(checkId, check =>
                {
                    if (token == _token) ShowCheck(check);
                }, _ => { });
            }
            catch (Exception e)
            {
                if (token != _token) return;
                SetVisible(_result, false);
                ShowError(e is ArgumentException ? e.Message : FailureText.ForAction(e));
            }
            finally
            {
                if (token == _token)
                {
                    _sending = false;
                    SetVisible(_shoot, false);
                    SetVisible(_again, true);
                    if (_live) _hint.text = LiveCheckGate.Hint(_gate.State);
                }
            }
        }

        private void ShowCheck(MaintenanceCheck check)
        {
            SetVisible(_result, true);
            _verdict.text = CheckText.Title(check);
            foreach (var name in new[] { "gp-badge--good", "gp-badge--damaged", "gp-badge--issued" })
                _verdict.EnableInClassList(name, name == CheckText.BadgeClass(check));
            _verdict.style.display = DisplayStyle.Flex;
            _explanation.text = CheckText.Explanation(check);
            var noted = check != null && check.State == CheckState.Reviewed && !string.IsNullOrWhiteSpace(check.Note);
            _note.text = noted ? $"Technician ({check.ReviewedByName}): {check.Note}" : string.Empty;
            SetVisible(_note, noted);
        }

        private void ShowError(string message)
        {
            _error.text = message ?? string.Empty;
            SetVisible(_error, !string.IsNullOrEmpty(message));
        }
    }
}
