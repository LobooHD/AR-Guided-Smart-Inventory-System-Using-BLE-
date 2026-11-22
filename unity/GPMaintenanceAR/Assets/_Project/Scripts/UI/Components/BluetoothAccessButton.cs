using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// The way out when the person said no to Bluetooth: a button that asks again. Android stops
    /// showing its question after a second no, so a refusal turns the button into the way to the
    /// phone's settings for this app. Hidden whenever permission isn't what is missing.
    /// </summary>
    public sealed class BluetoothAccessButton
    {
        private readonly Button _button;
        private readonly ScreenServices _services;
        private bool _refused;
        // True while Android's question is open, so a double tap can't ask twice.
        private bool _asking;

        public BluetoothAccessButton(Button button, ScreenServices services)
        {
            _button = button;
            _services = services;
            _button.clicked += OnClicked;
        }

        /// <summary>Call whenever the scan state is redrawn; permissions change behind the app's back.</summary>
        public void Refresh()
        {
            var needed = _services.AskForBeacons != null && ScanState.NeedsPermission(_services.Beacons);
            if (!needed) _refused = false;
            _button.EnableInClassList("gp-hidden", !needed);
            _button.text = _refused && _services.OpenAppSettings != null ? "Open phone settings" : "Allow Bluetooth";
        }

        private void OnClicked()
        {
            if (_asking) return;
            if (_refused && _services.OpenAppSettings != null)
            {
                // Back from Settings the button asks again first: the person may have allowed it there.
                _refused = false;
                _services.OpenAppSettings();
                Refresh();
                return;
            }
            if (_services.AskForBeacons == null) return;
            _asking = true;
            _button.SetEnabled(false);
            _services.AskForBeacons(granted =>
            {
                _asking = false;
                _button.SetEnabled(true);
                _refused = !granted;
                Refresh();
            });
        }
    }
}
