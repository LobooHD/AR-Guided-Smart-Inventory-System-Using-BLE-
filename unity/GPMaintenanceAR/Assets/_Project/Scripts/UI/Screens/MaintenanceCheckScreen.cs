using System;
using System.Collections.Generic;
using GP.Core.Domain;
using GP.Core.Push;
using GP.Core.Services;
using GP.UI.Components;
using UnityEngine;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// The maintenance check (the HoD's workflow): show a tool to the camera, send a photo, and see what
    /// the assistant on the workshop PC made of it, with the tool's maintenance instructions. The label
    /// is a suggestion for a technician; it never changes the tool's condition. Opened from a tool's page
    /// with the tool's id. Opened with an <see cref="OpenCheck"/> (a check alert was tapped), it shows that
    /// check as it was sent instead: its photo, the label and any technician's note, with no camera.
    /// Two ways to send the photo:
    /// - Photo: the person taps "Take photo".
    /// - Live: the drill detector runs on the phone on every frame and draws a box with its score around
    ///   the tool; once the whole tool is in view and held still, the app sends one photo by itself.
    ///   The detector only says where the tool is; the condition still comes from the workshop PC.
    /// </summary>
    public sealed class MaintenanceCheckScreen : ScreenController
    {
        private const string ToolCaption = "Drill";

        /// <summary>The live photo is the tool's box plus this margin (a share of the box's longer side),
        /// not the whole frame: fewer image tokens for the workshop PC's model. False sends the whole frame.</summary>
        // Off until the PC's damage test is rerun on these crops: a crop that cuts the bit tip could read as damage.
        public static bool CropLivePhoto = false;
        public const float LiveCropMargin = 0.15f;
        public const int LivePhotoSide = 1024;

        // The screen is redrawn this often while the live camera runs. Android's default is 30, and a
        // detector result is only picked up on a redraw, so 60 halves that wait. Put back on leaving.
        // 30, not 60: the detector runs at most 15 times a second anyway, and 60 drained the battery
        // (Salem, 2026-12-12: 8% to 3% in one short session).
        private const int LiveFrameRate = 30;

        /// <summary>Stops the camera when the live view has had nothing to do for a minute and a half
        /// (the phone left on the bench); a tap on the picture starts it again. False keeps it running.</summary>
        public static bool PauseWhenIdle = false;

        private readonly ScreenServices _services;
        private Label _title, _tool, _hint, _verdict, _explanation, _note, _instructions, _error, _speed;
        private VisualElement _preview, _result, _instructionsCard, _layer, _mode;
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
        private readonly BoxSmoother _smoother = new BoxSmoother();
        private readonly LivePerf _perf = new LivePerf();
        private readonly FrameStats _frames = new FrameStats();
        private readonly LiveIdle _idle = new LiveIdle();
        private Action<IReadOnlyList<DetectedBox>, int, int> _onBoxes;
        private bool _idlePaused;
        private IVisualElementScheduledItem _preparing;
        private bool _visible, _pausedByFocus, _firstBox;
        private float _liveSince;
        private float _lastDetectAt, _toolSeenAt, _speedShownAt, _rateSince;
        private int _results;
        private int? _frameRateBefore;

        // Bumped every time the screen opens or closes, so a late answer for an earlier visit is dropped.
        private int _token;

        // Bumped every time the camera is (re)started, by a visit, a mode switch or Check again, so a late
        // camera permission, detector result or photo send from the run before is dropped.
        private int _run;

        // Bumped for every photo sent and by Check again, so only the latest send may show its result.
        private int _send;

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
            _title = Q<Label>("title");
            _mode = Q<VisualElement>("mode");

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
            // The timings are for tuning the live view: development builds only.
            if (!Debug.isDebugBuild) _speed.AddToClassList("gp-hidden");
            _layer.Add(_speed);
            _preview.RegisterCallback<GeometryChangedEvent>(e =>
            {
                var side = e.newRect.width;
                if (side > 0 && Mathf.Abs(_preview.resolvedStyle.height - side) > 1) _preview.style.height = side;
            });

            // A touch on the picture counts as someone being there, and wakes a paused live view.
            _preview.RegisterCallback<PointerDownEvent>(_ => OnPreviewTouched());

            var back = Q<Button>("back");
            BackChevron.AddTo(back);
            back.clicked += () =>
            {
                if (!Router.Back()) Router.Navigate(ScreenId.Home, clearHistory: true);
            };
            // Take photo / Check again float over the foot of the page; the page keeps room for them.
            new BottomDock(Q<ScrollView>("scroll"), Q<VisualElement>("actions"));
            _shoot.clicked += TakeAndSend;
            _again.clicked += CheckAgain;
            _photoMode.clicked += () => SetMode(false);
            _liveMode.clicked += () => SetMode(true);
            // Leaving the app stops the camera and the detector; coming back starts them again.
            Application.focusChanged += OnFocus;
        }

        private void OnFocus(bool focused)
        {
            if (!_visible) return;
            if (!focused)
            {
                if (_camera == null) return;
                _pausedByFocus = true;
                _run++;
                _send++;
                StopCamera();
            }
            else if (_pausedByFocus)
            {
                _pausedByFocus = false;
                StartOver();
            }
        }

        // The detector's first run builds its GPU programs, a little each frame, from the moment the
        // screen opens, so Live is ready by the time it is tapped.
        private void StartPreparing()
        {
            _preparing?.Pause();
            _preparing = _image.schedule.Execute(() =>
            {
                var detector = _services.ToolDetector;
                if (!_visible || !detector.IsAvailable || detector.IsReady)
                {
                    _preparing?.Pause();
                    _preparing = null;
                    return;
                }
                // While Live runs, its own loop does the warm-up (faster: someone is waiting); never both in one frame.
                if (_liveLoop != null) return;
                detector.Prepare();
            }).StartingIn(400).Every(0);
        }

        public override async void OnShow(object argument)
        {
            var token = ++_token;
            _run++;
            _visible = true;
            if (argument is OpenCheck saved)
            {
                ShowSaved(token, saved);
                return;
            }
            ShowSavedLayout(false);
            _equipmentId = argument as string;
            StartPreparing();
            // Live is kept from the last visit, unless the detector can't run.
            if (_live && !_services.ToolDetector.IsAvailable) _live = false;
            Reset();
            ShowMode();
            if (string.IsNullOrEmpty(_equipmentId))
            {
                ShowError("No tool selected.");
                return;
            }

            _tool.text = "Loading...";
            // The camera starts now, not after the tool's name and instructions have come from the
            // server: those two waits were added to the time before the picture showed.
            StartOver();
            await LoadTool(token, _equipmentId);
        }

        // The tool's name, then its maintenance instructions; both for this visit only.
        private async System.Threading.Tasks.Task LoadTool(int token, string equipmentId)
        {
            try
            {
                var item = await _services.Equipment.GetAsync(equipmentId);
                if (token != _token) return;
                _tool.text = item?.Name ?? equipmentId;
            }
            catch (Exception)
            {
                if (token == _token) _tool.text = equipmentId;
            }

            try
            {
                var instructions = await _services.Checks.GetInstructionsAsync(equipmentId);
                if (token != _token) return;
                _instructions.text = instructions;
                SetVisible(_instructionsCard, !string.IsNullOrWhiteSpace(instructions));
            }
            catch (Exception)
            {
                // The instructions are extra; the check works without them.
            }
        }

        // ---------- a check that was already sent (opened from an alert) ----------

        private void ShowSaved(int token, OpenCheck saved)
        {
            _equipmentId = string.IsNullOrEmpty(saved.EquipmentId) ? null : saved.EquipmentId;
            Reset();
            ShowSavedLayout(true);
            SetVisible(_instructionsCard, false);
            _tool.text = _equipmentId == null ? string.Empty : "Loading...";
            _hint.text = "Loading the check…";
            var toolLoading = _equipmentId != null;
            if (toolLoading) _ = LoadTool(token, _equipmentId);

            _watch = _services.Checks.Watch(saved.InspectionId, check =>
            {
                if (token != _token || check == null) return;
                SetVisible(_hint, false);
                ShowError(null);
                ShowSavedPhoto(check.Photo);
                ShowCheck(check);
                // The alert didn't say which tool: the check does.
                if (toolLoading || string.IsNullOrEmpty(check.EquipmentId)) return;
                toolLoading = true;
                _equipmentId = check.EquipmentId;
                _ = LoadTool(token, check.EquipmentId);
            }, error =>
            {
                if (token != _token) return;
                SetVisible(_hint, false);
                ShowError(error is RepositoryException { Reason: RepositoryFailure.NotFound }
                    ? "This check was removed."
                    : FailureText.ForLoad(error, "Couldn't load this check. Check your connection."));
            });
        }

        // The camera controls are hidden for a saved check, and its photo is shown whole.
        private void ShowSavedLayout(bool saved)
        {
            if (_title != null) _title.text = saved ? "Maintenance check" : "Check condition";
            SetVisible(_mode, !saved);
            if (saved)
            {
                SetVisible(_shoot, false);
                SetVisible(_again, false);
            }
            _image.scaleMode = saved ? ScaleMode.ScaleToFit : ScaleMode.ScaleAndCrop;
        }

        private void ShowSavedPhoto(byte[] jpeg)
        {
            // The photo never changes; it is decoded once per visit.
            if (_still != null || jpeg == null || jpeg.Length == 0) return;
            var photo = new Texture2D(2, 2);
            if (!photo.LoadImage(jpeg))
            {
                UnityEngine.Object.Destroy(photo);
                return;
            }
            _still = photo;
            _image.image = photo;
        }

        public override void OnHide()
        {
            _visible = false;
            _pausedByFocus = false;
            _preparing?.Pause();
            _preparing = null;
            _token++;
            _run++;
            _send++;
            Reset();
        }

        private void SetMode(bool live)
        {
            if (live == _live) return;
            if (live && !_services.ToolDetector.IsAvailable)
            {
                ShowError(_services.ToolDetector.Unavailable ?? "Live view isn't available on this phone.");
                return;
            }
            _live = live;
            ShowMode();
            // The camera is already running: keep it, and only start or stop the detector. Closing and
            // opening the camera again took half a second.
            if (_camera != null && _camera.isPlaying && _still == null && !_sending)
            {
                SwitchInPlace();
                return;
            }
            // Before the tool has loaded, OnShow has already asked for the camera; it starts in the mode
            // chosen by then (StartCamera looks at _live).
            if (!string.IsNullOrEmpty(_equipmentId) && _tool.text != "Loading...") StartOver();
        }

        private void SwitchInPlace()
        {
            _send++;
            _watch?.Dispose();
            _watch = null;
            _gate.Reset();
            _smoother.Reset();
            ClearBoxes();
            ShowError(null);
            SetVisible(_result, false);
            SetVisible(_again, false);
            SetVisible(_shoot, !_live);
            _shoot.SetEnabled(!_live);
            SetVisible(_hint, true);
            _hint.text = ModeHint();
            StopLiveLoop();
            if (_live) StartLiveLoop(_run);
        }

        private string ModeHint() => _live
            ? LiveCheckGate.Hint(LiveCheckState.NoTool)
            : "Hold the phone so the whole tool is in view, on a plain surface with good light.";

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
            _idlePaused = false;
            _idle.Reset();
            _gate.Reset();
            _smoother.Reset();
            ClearBoxes();
            ShowError(null);
            SetVisible(_result, false);
            SetVisible(_again, false);
            SetVisible(_shoot, !_live);
            SetVisible(_hint, true);
            _hint.text = ModeHint();
            _shoot.SetEnabled(false);
        }

        private void StartOver()
        {
            var token = ++_run;
            _send++;
            Reset();
            _services.RequestCamera(granted =>
            {
                if (token != _run) return;
                if (!granted)
                {
                    ShowError("Allow camera access in Settings.");
                    return;
                }
                StartCamera(token);
            });
        }

        private void StartCamera(int token)
        {
            // Never two cameras: whatever ran before is stopped first.
            StopCamera();
            var devices = WebCamTexture.devices;
            if (devices.Length == 0)
            {
                ShowError("This phone has no camera Shelfinder can use.");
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
            if (_live) StartLiveLoop(token);
        }

        private void StartLiveLoop(int token)
        {
            StopLiveLoop();
            _frameRateBefore = Application.targetFrameRate;
            Application.targetFrameRate = LiveFrameRate;
            _toolSeenAt = _rateSince = _liveSince = Time.realtimeSinceStartup;
            _results = 0;
            _firstBox = false;
            _idle.Reset();
            _idle.Touch(_liveSince);
            // One callback for the whole run, not a new one for every detection.
            _onBoxes = (boxes, width, height) => OnBoxes(token, boxes, width, height);
            // Looked at on every redraw; a detection starts only on a new camera picture, at most 15
            // times a second (LiveCadence), and only when the detector is free.
            _liveLoop = _image.schedule.Execute(() => LiveTick(token)).Every(0);
        }

        private void StopLiveLoop()
        {
            _liveLoop?.Pause();
            _liveLoop = null;
            if (_frameRateBefore.HasValue) Application.targetFrameRate = _frameRateBefore.Value;
            _frameRateBefore = null;
        }

        private void StopCamera()
        {
            _turner?.Pause();
            _turner = null;
            StopLiveLoop();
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
            if (token != _run || !_live || _camera == null || !_camera.isPlaying) return;
            // Every redraw's length, for the log: this is what "smooth" means in numbers.
            _frames.Add(Time.unscaledDeltaTime);
            var now = Time.realtimeSinceStartup;
            if (PauseWhenIdle && !_sending && _idle.ShouldPause(now))
            {
                PauseForIdle();
                return;
            }
            if (detector.Busy) return;
            if (!detector.IsReady)
            {
                // Tapped before the warm-up finished: finish it here, as fast as the frames allow.
                detector.Prepare(urgent: true);
                SetHint("Getting the live view ready…");
                return;
            }
            // The same camera picture twice would be the same boxes for twice the GPU work.
            if (!_camera.didUpdateThisFrame) return;
            // Slower when nothing is in view, and slower still as the phone warms up.
            PhoneVitals.Refresh(now);
            if (now - _lastDetectAt < LivePowerPolicy.Gap(_gate.State, now - _toolSeenAt, PhoneVitals.ThermalStatus, PhoneVitals.Headroom)) return;
            _lastDetectAt = now;
            detector.Detect(_camera, _onBoxes);
        }

        // Nothing has happened for a minute and a half: the camera stops (it is the dearest part to
        // keep on) until the picture is tapped. A result on the screen, or one on its way, stays.
        private void PauseForIdle()
        {
            StopCamera();
            _image.image = null;
            _idlePaused = true;
            _smoother.Reset();
            ClearBoxes();
            SetHint("Paused. Tap to resume.");
            Debug.Log("[live-perf] paused: nothing happened for a while");
        }

        private void OnPreviewTouched()
        {
            _idle.Touch(Time.realtimeSinceStartup);
            if (!_idlePaused || !_visible) return;
            _idlePaused = false;
            SetHint(LiveCheckGate.Hint(_gate.State));
            // The same run: an answer still on its way for the last photo is kept.
            StartCamera(_run);
        }

        private void OnBoxes(int token, IReadOnlyList<DetectedBox> boxes, int frameWidth, int frameHeight)
        {
            if (token != _run || !_live || _camera == null) return;
            var now = Time.realtimeSinceStartup;
            DetectedBox? best = boxes.Count > 0 ? boxes[0] : (DetectedBox?)null;
            // The box drawn is smoothed; the check below still uses the detector's own box.
            var drawn = _smoother.Update(best, now);
            DrawBox(drawn, frameWidth, frameHeight);
            ShowSpeed(now);
            LogPerf(now, best.HasValue);

            if (best.HasValue) _toolSeenAt = now;
            var state = _gate.Update(best, frameWidth, frameHeight, now);
            _idle.Update(state, now);
            if (!_sending) SetHint(LiveCheckGate.Hint(state));
            if (state == LiveCheckState.Ready && !_sending) SendLive(token, best.Value, frameWidth, frameHeight);
        }

        // Four times a second, not on every result: new text is the dearest thing this screen draws.
        // "38 ms (6) · 416 px · 19/s": picture to boxes, of which the main thread; input side; results a second.
        private void ShowSpeed(float now)
        {
            if (!Debug.isDebugBuild) return;
            _results++;
            if (now - _speedShownAt < 0.25f) return;
            var detector = _services.ToolDetector;
            var rate = now > _rateSince ? _results / (now - _rateSince) : 0;
            _speed.text = detector is IToolDetectorTimings t
                ? $"{Mathf.RoundToInt(detector.LastMs)} ms ({Mathf.RoundToInt(t.MainThreadMs)}) · {t.InputSide} px · {Mathf.RoundToInt(rate)}/s"
                : $"{Mathf.RoundToInt(detector.LastMs)} ms · {Mathf.RoundToInt(rate)}/s";
            _speedShownAt = _rateSince = now;
            _results = 0;
        }

        // A line in the phone's log every 5 seconds (adb logcat -s Unity), to see speed and battery
        // over a session; and when the first box came after Live started.
        private void LogPerf(float now, bool seen)
        {
            var detector = _services.ToolDetector;
            var timings = detector as IToolDetectorTimings;
            if (seen && !_firstBox)
            {
                _firstBox = true;
                Debug.Log($"[live-perf] first box {(now - _liveSince) * 1000f:0} ms after Live started");
            }
            _perf.Add(detector.LastMs, timings?.MainThreadMs ?? 0, now);
            // The line's text is put together only when a line is due, not on every result.
            if (!_perf.Due(now, 5f)) return;
            var battery = SystemInfo.batteryLevel >= 0 ? $", battery {SystemInfo.batteryLevel * 100:0}%" : "";
            var line = _perf.Report(now, 5f, $", {timings?.InputSide ?? 0} px{_frames.Summary()}{battery}{PhoneVitals.LogText()}");
            if (line != null) Debug.Log(line);
        }

        private void SetHint(string text)
        {
            if (_hint.text != text) _hint.text = text;
        }

        // The one box the live view shows (the smoothed best), or none. No list and no array per result.
        private void DrawBox(DetectedBox? drawn, int frameWidth, int frameHeight)
        {
            var shown = 0;
            var view = drawn.HasValue ? ToolDetection.ToSquareView(drawn.Value, frameWidth, frameHeight) : null;
            if (view.HasValue)
            {
                var box = drawn.Value;
                var element = BoxElement(shown++);
                var v = view.Value;
                element.style.left = Length.Percent(v.X1 * 100);
                element.style.top = Length.Percent(v.Y1 * 100);
                element.style.width = Length.Percent(v.Width * 100);
                element.style.height = Length.Percent(v.Height * 100);
                element.EnableInClassList("gp-live-box--weak", box.Score < _gate.MinScore);
                // Near the top the caption goes inside the box, or the preview's edge would cut it off.
                element.EnableInClassList("gp-live-box--top", v.Y1 < 0.1f);
                // The caption is rebuilt only when its number changes.
                var percent = Mathf.RoundToInt(box.Score * 100);
                if (!(element.userData is int shownPercent) || shownPercent != percent)
                {
                    ((Label)element[0]).text = box.Caption(ToolCaption);
                    element.userData = percent;
                }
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
        // The photo is made without stopping the picture: cropped and turned on the GPU, read back a
        // frame or two later, and made into a JPEG on a background thread.
        private async void SendLive(int token, DetectedBox tool, int frameWidth, int frameHeight)
        {
            // At once, so the frames that arrive while the photo is being made don't ask for another.
            _gate.MarkSent();
            _sending = true;
            var started = Time.realtimeSinceStartup;
            byte[] jpeg = null;
            try
            {
                var crop = CropLivePhoto
                    ? ToolDetection.CropAround(tool, frameWidth, frameHeight, LiveCropMargin, LivePhotoSide)
                    : ToolDetection.WholeFrame(frameWidth, frameHeight, PhotoCapture.MaxSide);
                jpeg = await PhotoCapture.JpegAsync(_camera, crop, MaintenanceCheck.MaxPhotoBytes);
            }
            catch (Exception e)
            {
                Debug.LogException(e);
            }
            if (token != _run) return;
            if (jpeg == null)
            {
                _sending = false;
                ShowError("The photo couldn't be made. Tap Check again.");
                SetVisible(_again, true);
                return;
            }
            Submit(token, jpeg, (Time.realtimeSinceStartup - started) * 1000f);
        }

        // ---------- photo ----------

        private void TakeAndSend()
        {
            if (_sending || _camera == null || !_camera.isPlaying) return;
            var token = _run;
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
                StartOver();
                return;
            }
            // Live: the camera is already running; just allow a new photo for the tool in view.
            _send++;
            _sending = false;
            _watch?.Dispose();
            _watch = null;
            _gate.Reset();
            ShowError(null);
            SetVisible(_result, false);
            SetVisible(_again, false);
            _hint.text = LiveCheckGate.Hint(LiveCheckState.NoTool);
        }

        // photoMs: how long the photo took to make, for the latency line in the log (live mode only).
        private async void Submit(int token, byte[] jpeg, float photoMs = 0)
        {
            var started = Time.realtimeSinceStartup;
            var answered = false;
            var send = ++_send;
            var failed = false;
            _sending = true;
            ShowError(null);
            _watch?.Dispose();
            _watch = null;
            ShowCheck(null);
            if (_live) _hint.text = "Sending the photo…";
            try
            {
                var checkId = await _services.Checks.SubmitAsync(_equipmentId, _services.CurrentUser, jpeg);
                if (token != _run || send != _send) return;
                _watch?.Dispose();
                var uploadMs = (Time.realtimeSinceStartup - started) * 1000f;
                _watch = _services.Checks.Watch(checkId, check =>
                {
                    if (token != _run || send != _send) return;
                    ShowCheck(check);
                    if (answered || check == null || check.State == CheckState.Pending) return;
                    answered = true;
                    // One line per check, to see where the wait goes: read it with adb logcat -s Unity.
                    Debug.Log($"[check-latency] photo {jpeg.Length / 1024} KB made in {photoMs:0} ms, sent in {uploadMs:0} ms, " +
                              $"answer {(Time.realtimeSinceStartup - started) * 1000f:0} ms after sending started");
                }, _ => { });
            }
            catch (Exception e)
            {
                if (token != _run || send != _send) return;
                failed = true;
                SetVisible(_result, false);
                ShowError(e is ArgumentException ? e.Message : FailureText.ForAction(e));
            }
            finally
            {
                if (token == _run && send == _send)
                {
                    _sending = false;
                    SetVisible(_shoot, false);
                    SetVisible(_again, true);
                    // A failed live send says so, instead of "Checked".
                    if (_live) _hint.text = failed ? "The photo wasn't sent. Tap Check again." : LiveCheckGate.Hint(_gate.State);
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
