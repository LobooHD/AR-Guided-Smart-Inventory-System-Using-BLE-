using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using GP.Core.Domain;
using GP.Core.Policies;
using GP.Core.Services;

namespace GP.Infrastructure.Demo
{
    /// <summary>
    /// Five fake tools held in memory, matching firebase/seed/dummy-data.json.
    /// Lets you click through every screen in the Editor before Firebase is set up.
    /// Same business rules as the server (through EquipmentPolicy), so the demo does not teach the
    /// UI bad habits.
    /// </summary>
    public sealed class InMemoryEquipmentRepository : IEquipmentRepository
    {
        // The demo accounts (see DemoAuthService), one id each like the seed's users.
        public const string AdminUid = "demo-admin";
        public const string TechUid = "demo-tech";
        public const string EmployeeOneUid = "demo-employee1";
        public const string EmployeeTwoUid = "demo-employee2";

        private readonly Dictionary<string, Equipment> _items;
        private readonly Dictionary<string, StorageLocation> _locations;
        private readonly Dictionary<string, List<ConditionNote>> _notes = new Dictionary<string, List<ConditionNote>>();
        private event Action<IReadOnlyList<Equipment>> Changed;

        public InMemoryEquipmentRepository()
        {
            _locations = new[]
            {
                new StorageLocation("loc-shelf-a1", "Shelf A, row 1", "Workshop", 1.5f, 0f, 3.0f),
                new StorageLocation("loc-shelf-a2", "Shelf A, row 2", "Workshop", 1.5f, 0f, 4.5f),
                new StorageLocation("loc-cabinet-b", "Cabinet B", "Workshop", -2.0f, 0f, 5.0f),
                new StorageLocation("loc-floor-c", "Floor bay C", "Yard", 0f, 0f, 8.0f),
                new StorageLocation("place-middle-of-the-room", "middle of the room", "Workshop", 0f, 0f, 0f),
            }.ToDictionary(l => l.Id);

            _items = new[]
            {
                Make("eq-pipe-wrench", "Pipe Wrench 24in", "Hand tool", "PW-24-001", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", "loc-shelf-a1", EquipmentCondition.Good,
                    EmployeeTwoUid, "Employee Two", EmployeeOneUid, "Employee One"),
                Make("eq-torque-wrench", "Torque Wrench 1/2in Drive", "Hand tool", "TW-12-002", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:2", "loc-shelf-a1", EquipmentCondition.Good),
                Make("eq-pressure-gauge", "Pressure Gauge 0-5000 psi", "Instrument", "PG-5K-003", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:3", "loc-shelf-a2", EquipmentCondition.Good),
                Make("eq-gas-detector", "Portable H2S Gas Detector", "Safety", "GD-H2S-004", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:4", "loc-cabinet-b", EquipmentCondition.Damaged),
                Make("eq-field-toolbox", "Field Toolbox", "Kit", "TB-FLD-005", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:5", "loc-floor-c", EquipmentCondition.Good),
                // The one real tool so far (Salem, 2026-12-11). No beacon is linked to it yet.
                Make("eq-power-drill", "Portable Power Drill", "Power tool", "", "", "place-middle-of-the-room", EquipmentCondition.Good),
            }.ToDictionary(e => e.Id);

            _notes["eq-gas-detector"] = new List<ConditionNote>
            {
                new ConditionNote("n2", "Field Technician", EquipmentCondition.Damaged, "Calibration kit ordered. Housing also cracked near the clip.", DateTime.UtcNow.AddHours(-2)),
                new ConditionNote("n1", "Field Technician", EquipmentCondition.Damaged, "Sensor fails bump test. Do not use until recalibrated.", DateTime.UtcNow.AddDays(-1)),
            };
            _notes["eq-pipe-wrench"] = new List<ConditionNote>
            {
                new ConditionNote("n3", "Field Technician", EquipmentCondition.Good, "Adjusting nut cleaned and oiled, jaws grip pipe without slipping.", DateTime.UtcNow.AddMinutes(-30)),
            };
        }

        public IDisposable WatchAll(Action<IReadOnlyList<Equipment>> onChanged, Action<Exception> onError)
        {
            Changed += onChanged;
            onChanged(Snapshot());
            return new Subscription(() => Changed -= onChanged);
        }

        public Task<Equipment> GetAsync(string equipmentId) =>
            Task.FromResult(equipmentId != null && _items.TryGetValue(equipmentId, out var item) ? item : null);

        public Task<Equipment> FindByBeaconAsync(string normalizedBeaconId) =>
            Task.FromResult(_items.Values.FirstOrDefault(e => e.BeaconId == normalizedBeaconId));

        public Task<IReadOnlyList<ConditionNote>> GetLatestNotesAsync(string equipmentId, int count)
        {
            IReadOnlyList<ConditionNote> notes = _notes.TryGetValue(equipmentId, out var list)
                ? list.OrderByDescending(n => n.CreatedAt).Take(count).ToList()
                : new List<ConditionNote>();
            return Task.FromResult(notes);
        }

        public Task<StorageLocation> GetLocationAsync(string locationId) =>
            Task.FromResult(locationId != null && _locations.TryGetValue(locationId, out var loc) ? loc : null);

        public Task IssueAsync(string equipmentId, UserProfile user)
        {
            var item = Require(equipmentId);
            if (item.IsIssued) throw new InvalidOperationException("Someone already has this tool.");
            if (item.Condition == EquipmentCondition.Damaged) throw new InvalidOperationException("Damaged tools cannot be issued.");
            if (!EquipmentPolicy.CanIssue(item, user)) throw new InvalidOperationException("This account can't issue tools.");

            Replace(item, EquipmentStatus.Issued, item.Condition, user.Uid, user.DisplayName, item.LastUserUid, item.LastUserName);
            return Task.CompletedTask;
        }

        public Task ReturnAsync(string equipmentId, UserProfile user)
        {
            var item = Require(equipmentId);
            if (!item.IsIssued) throw new InvalidOperationException("This tool is not issued.");
            if (!EquipmentPolicy.CanReturn(item, user)) throw new InvalidOperationException("Only the person holding the tool can return it.");

            // Whoever had it becomes the last user, so the next holder sees who had it before them.
            Replace(item, EquipmentStatus.Available, item.Condition, null, null, item.HolderUid, item.HolderName);
            return Task.CompletedTask;
        }

        public Task AddConditionNoteAsync(string equipmentId, UserProfile author, EquipmentCondition condition, string message)
        {
            var item = Require(equipmentId);
            if (!EquipmentPolicy.CanWriteConditionNote(author)) throw new InvalidOperationException("Only technicians can write condition notes.");
            var text = ConditionNote.NormalizeMessage(message);

            if (!_notes.TryGetValue(equipmentId, out var list)) _notes[equipmentId] = list = new List<ConditionNote>();
            list.Add(new ConditionNote(Guid.NewGuid().ToString("N"), author.DisplayName, condition, text, DateTime.UtcNow));

            if (item.Condition != condition)
                Replace(item, item.Status, condition, item.HolderUid, item.HolderName, item.LastUserUid, item.LastUserName);
            return Task.CompletedTask;
        }

        private static Equipment Make(string id, string name, string category, string serial, string beaconId, string location,
            EquipmentCondition condition, string holderUid = null, string holderName = null,
            string lastUid = null, string lastName = null) =>
            new Equipment(id, name, category, serial, beaconId, location,
                holderUid == null ? EquipmentStatus.Available : EquipmentStatus.Issued, condition,
                holderUid, holderName, lastUid, lastName, DateTime.UtcNow);

        private Equipment Require(string id) =>
            id != null && _items.TryGetValue(id, out var item) ? item : throw new InvalidOperationException("This tool no longer exists.");

        private void Replace(Equipment old, EquipmentStatus status, EquipmentCondition condition,
            string holderUid, string holderName, string lastUid, string lastName)
        {
            _items[old.Id] = new Equipment(old.Id, old.Name, old.Category, old.SerialNumber, old.BeaconId,
                old.LocationId, status, condition, holderUid, holderName, lastUid, lastName, DateTime.UtcNow);
            Changed?.Invoke(Snapshot());
        }

        private IReadOnlyList<Equipment> Snapshot() => _items.Values.OrderBy(e => e.Name).ToList();

        private sealed class Subscription : IDisposable
        {
            private Action _onDispose;
            public Subscription(Action onDispose) => _onDispose = onDispose;
            public void Dispose()
            {
                _onDispose?.Invoke();
                _onDispose = null;
            }
        }
    }
}
