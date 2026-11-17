using System;
using GP.Core.Domain;
using GP.Core.Navigation;
using GP.Core.Services;
using GP.UI;
using UnityEngine;

namespace GP.App
{
    /// <summary>
    /// Turns beacon readings into what the user sees. Every change feeds "Tools near you".
    /// Holding the phone against a tool (the beacon reads "immediate") opens that tool's page from
    /// anywhere in the app once signed in, the way a chip tap used to.
    /// Nothing opens on the login screen, so nobody can browse equipment without signing in.
    /// </summary>
    internal sealed class BeaconCoordinator : IDisposable
    {
        private readonly IBeaconScanner _scanner;
        private readonly ScreenServices _services;
        private readonly ScreenRouter _router;
        private readonly ScanDebouncer _debouncer = new ScanDebouncer();

        public BeaconCoordinator(IBeaconScanner scanner, ScreenServices services, ScreenRouter router)
        {
            _scanner = scanner;
            _services = services;
            _router = router;
            _scanner.BeaconUpdated += OnBeacon;
        }

        public void Dispose() => _scanner.BeaconUpdated -= OnBeacon;

        private void OnBeacon(string beaconId, BeaconProximity proximity, int smoothedRssi)
        {
            // Phones and receiver boards send the project UUID too. Next to one, the phone read
            // "immediate" and opened "this beacon isn't linked to any tool".
            if (!BeaconId.IsTool(beaconId)) return;
            var before = _services.Nearby.ProximityOf(beaconId);
            _services.Nearby.Update(beaconId, proximity, smoothedRssi);
            // Only the moment the phone comes up against the tool, not every reading while it stays there.
            if (proximity == BeaconProximity.Immediate && before != BeaconProximity.Immediate) OpenTool(beaconId);
        }

        private async void OpenTool(string beaconId)
        {
            if (_services.CurrentUser == null) return;
            // The camera view says "You've reached it" itself and offers the tool's page; swapping
            // the camera for the page at that moment would take the answer off the screen.
            if (_router.Current == ScreenId.ArFinder) return;
            // The reading can flicker in and out of "immediate" while the phone is held there.
            if (!_debouncer.ShouldHandle(beaconId, DateTime.UtcNow)) return;

            try
            {
                var item = await _services.Equipment.FindByBeaconAsync(beaconId);
                // The person may have signed out, or opened the camera view, while the lookup was running.
                if (_services.CurrentUser == null || _router.Current == ScreenId.ArFinder) return;
                if (item == null)
                {
                    // Not logging the beacon id on purpose: logs end up in bug reports.
                    // Once on screen is enough; holding it there again only stacked copies behind Back.
                    if (!_router.IsShowing(ScreenId.EquipmentDetail, UnknownBeacon.Instance))
                        _router.Navigate(ScreenId.EquipmentDetail, UnknownBeacon.Instance);
                    return;
                }
                if (_router.IsShowing(ScreenId.EquipmentDetail, item.Id)) return;
                _router.Navigate(ScreenId.EquipmentDetail, item.Id);
            }
            catch (Exception e)
            {
                Debug.LogWarning($"Beacon lookup failed: {e.GetType().Name}");
                // The person held the phone to a tool on purpose; say why nothing opened.
                if (_services.CurrentUser == null || _router.Current == ScreenId.Login || _router.Current == ScreenId.ArFinder) return;
                _router.Navigate(ScreenId.EquipmentDetail, new BeaconLookupFailed(
                    FailureText.ForLoad(e, "Couldn't look up this tool. Check your connection, then hold the phone to it again.")));
            }
        }
    }
}
