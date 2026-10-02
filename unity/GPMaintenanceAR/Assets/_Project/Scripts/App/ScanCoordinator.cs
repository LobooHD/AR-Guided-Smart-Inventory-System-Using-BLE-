using System;
using GP.Core.Services;
using GP.UI;
using UnityEngine;

namespace GP.App
{
    /// <summary>
    /// A chip tap anywhere in the app (once signed in) jumps to that tool's page, except while
    /// tracking that same tool, where it confirms "you've reached the equipment" instead.
    /// Scans on the login screen are ignored so nobody can browse equipment without signing in.
    /// </summary>
    internal sealed class ScanCoordinator : IDisposable
    {
        private readonly ITagReader _reader;
        private readonly ScreenServices _services;
        private readonly ScreenRouter _router;

        public ScanCoordinator(ITagReader reader, ScreenServices services, ScreenRouter router)
        {
            _reader = reader;
            _services = services;
            _router = router;
            _reader.TagScanned += OnTag;
        }

        public void Dispose() => _reader.TagScanned -= OnTag;

        private async void OnTag(string tagId)
        {
            if (_services.CurrentUser == null) return;
            if (_services.Guidance.TryConfirmTag(tagId)) return;

            try
            {
                var item = await _services.Equipment.FindByTagAsync(tagId);
                if (item == null)
                {
                    // Not logging the tag id on purpose: logs end up in bug reports.
                    Debug.Log("Scanned a tag that isn't linked to any tool.");
                    return;
                }
                _router.Navigate(ScreenId.EquipmentDetail, item.Id);
            }
            catch (Exception e)
            {
                Debug.LogWarning($"Tag lookup failed: {e.Message}");
            }
        }
    }
}
