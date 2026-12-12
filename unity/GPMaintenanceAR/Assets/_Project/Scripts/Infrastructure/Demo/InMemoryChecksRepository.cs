using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using GP.Core.Domain;
using GP.Core.Services;

namespace GP.Infrastructure.Demo
{
    /// <summary>
    /// Maintenance checks without a backend, for clicking through the screen in the Editor. There is
    /// no assistant here, so every check is labelled "Not sure" two seconds after it is sent.
    /// </summary>
    public sealed class InMemoryChecksRepository : IChecksRepository
    {
        private readonly Dictionary<string, MaintenanceCheck> _checks = new Dictionary<string, MaintenanceCheck>();
        private event Action<MaintenanceCheck> Changed;

        public async Task<string> SubmitAsync(string equipmentId, UserProfile user, byte[] jpeg)
        {
            if (jpeg == null || jpeg.Length == 0 || jpeg.Length > MaintenanceCheck.MaxPhotoBytes)
                throw new ArgumentException("The photo is too large to send. Try again.");
            var id = Guid.NewGuid().ToString("N");
            _checks[id] = new MaintenanceCheck(id, equipmentId, CheckState.Pending, CheckVerdict.None, null, null, null, jpeg);
            Label(id);
            await Task.Yield();
            return id;
        }

        private async void Label(string id)
        {
            await Task.Delay(2000);
            var old = _checks[id];
            var labelled = new MaintenanceCheck(id, old.EquipmentId, CheckState.Checked, CheckVerdict.Unsure, "demo data: there is no assistant in the Editor", null, null, old.Photo);
            _checks[id] = labelled;
            Changed?.Invoke(labelled);
        }

        public IDisposable Watch(string checkId, Action<MaintenanceCheck> onChanged, Action<Exception> onError)
        {
            void OnChanged(MaintenanceCheck check)
            {
                if (check.Id == checkId) onChanged(check);
            }
            Changed += OnChanged;
            if (_checks.TryGetValue(checkId, out var now)) onChanged(now);
            else onError?.Invoke(new RepositoryException(RepositoryFailure.NotFound));
            return new Unsubscribe(() => Changed -= OnChanged);
        }

        public Task<string> GetInstructionsAsync(string equipmentId) =>
            Task.FromResult(equipmentId == "eq-power-drill" ? "If the bit is missing or anything is taped on, take the drill out of use and tell the technician." : string.Empty);

        private sealed class Unsubscribe : IDisposable
        {
            private Action _stop;
            public Unsubscribe(Action stop) => _stop = stop;

            public void Dispose()
            {
                _stop?.Invoke();
                _stop = null;
            }
        }
    }
}
