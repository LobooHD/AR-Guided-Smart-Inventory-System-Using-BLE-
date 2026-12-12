using System;
using GP.Core.Domain;
using GP.Core.Services;
using GP.UI.Components;
using UnityEngine;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// The maintenance check (the HoD's workflow): take a photo of a tool, send it, and see what the
    /// assistant on the workshop PC made of it, with the tool's maintenance instructions. The label is
    /// a suggestion for a technician; it never changes the tool's condition. Opened from a tool's page.
    /// </summary>
    public sealed class MaintenanceCheckScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private Label _tool, _hint, _verdict, _explanation, _note, _instructions, _error;
        private VisualElement _preview, _result, _instructionsCard;
        private Button _shoot, _again;
        private Image _image;

        private WebCamTexture _camera;
        private Texture2D _still;
        private IVisualElementScheduledItem _turner;
        private IDisposable _watch;
        private string _equipmentId;
        private bool _sending;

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

            // A square frame, so the camera picture can be turned without spilling over.
            _image = new Image { scaleMode = ScaleMode.ScaleAndCrop };
            _image.style.flexGrow = 1;
            _preview.Add(_image);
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
            _again.clicked += () => StartOver(_token);
        }

        public override async void OnShow(object argument)
        {
            var token = ++_token;
            _equipmentId = argument as string;
            Reset();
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

        private void Reset()
        {
            StopCamera();
            _watch?.Dispose();
            _watch = null;
            if (_still != null) UnityEngine.Object.Destroy(_still);
            _still = null;
            _image.image = null;
            _sending = false;
            ShowError(null);
            SetVisible(_result, false);
            SetVisible(_again, false);
            SetVisible(_shoot, true);
            SetVisible(_hint, true);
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
                    ShowError("The camera is needed to take the photo. Allow it in the phone's settings for this app.");
                    return;
                }
                StartCamera();
            });
        }

        private void StartCamera()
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
        }

        private void StopCamera()
        {
            _turner?.Pause();
            _turner = null;
            if (_camera != null)
            {
                _camera.Stop();
                UnityEngine.Object.Destroy(_camera);
            }
            _camera = null;
            _image.style.rotate = new Rotate(new Angle(0, AngleUnit.Degree));
            _image.style.scale = new Scale(Vector3.one);
        }

        private async void TakeAndSend()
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

            _sending = true;
            ShowError(null);
            _shoot.SetEnabled(false);
            SetVisible(_hint, false);
            ShowCheck(null);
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
