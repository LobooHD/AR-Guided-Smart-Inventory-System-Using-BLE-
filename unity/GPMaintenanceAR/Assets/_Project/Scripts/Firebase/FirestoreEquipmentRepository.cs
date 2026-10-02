using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Firebase.Firestore;
using GP.Core.Domain;
using GP.Core.Policies;
using GP.Core.Services;

namespace GP.Firebase
{
    /// <summary>
    /// Equipment reads and writes against Firestore.
    ///
    /// Every status change is a transaction that writes two documents: a new tracking log and
    /// the equipment update pointing at it (lastLogId). firestore.rules checks the pair, so a
    /// status can never change without history. See docs/architecture/database-schema.md.
    /// </summary>
    public sealed class FirestoreEquipmentRepository : IEquipmentRepository
    {
        private readonly FirebaseFirestore _db = FirebaseFirestore.DefaultInstance;

        private CollectionReference EquipmentCollection => _db.Collection(FirestorePaths.Equipment);
        private CollectionReference Logs => _db.Collection(FirestorePaths.TrackingLogs);

        public IDisposable WatchAll(Action<IReadOnlyList<Equipment>> onChanged, Action<Exception> onError)
        {
            var registration = EquipmentCollection.OrderBy("name").Listen(snapshot =>
            {
                try
                {
                    onChanged(snapshot.Documents.Select(FirestoreMapping.ToEquipment).ToList());
                }
                catch (Exception e)
                {
                    onError?.Invoke(e);
                }
            });
            return new ListenerHandle(registration);
        }

        public async Task<Equipment> GetAsync(string equipmentId)
        {
            var snapshot = await EquipmentCollection.Document(equipmentId).GetSnapshotAsync();
            return snapshot.Exists ? FirestoreMapping.ToEquipment(snapshot) : null;
        }

        public async Task<Equipment> FindByTagAsync(string normalizedTagId)
        {
            var tag = await _db.Collection(FirestorePaths.Tags).Document(normalizedTagId).GetSnapshotAsync();
            if (!tag.Exists || !tag.TryGetValue<string>("equipmentId", out var equipmentId)) return null;
            return await GetAsync(equipmentId);
        }

        public async Task<IReadOnlyList<ConditionNote>> GetLatestNotesAsync(string equipmentId, int count)
        {
            var snapshot = await EquipmentCollection.Document(equipmentId)
                .Collection(FirestorePaths.ConditionNotes)
                .OrderByDescending("createdAt")
                .Limit(count)
                .GetSnapshotAsync();
            return snapshot.Documents.Select(FirestoreMapping.ToNote).ToList();
        }

        public async Task<StorageLocation> GetLocationAsync(string locationId)
        {
            if (string.IsNullOrEmpty(locationId)) return null;
            var snapshot = await _db.Collection(FirestorePaths.Locations).Document(locationId).GetSnapshotAsync();
            return snapshot.Exists ? FirestoreMapping.ToLocation(snapshot) : null;
        }

        public Task IssueAsync(string equipmentId, UserProfile user) =>
            ChangeWithLog(equipmentId, user, "issue",
                current => EquipmentPolicy.CanIssue(current, user),
                new Dictionary<string, object>
                {
                    ["status"] = "issued",
                    ["holderUid"] = user.Uid,
                    ["holderName"] = user.DisplayName,
                    ["lastUserUid"] = user.Uid,
                    ["lastUserName"] = user.DisplayName,
                });

        public Task ReturnAsync(string equipmentId, UserProfile user) =>
            ChangeWithLog(equipmentId, user, "return",
                current => EquipmentPolicy.CanReturn(current, user),
                new Dictionary<string, object>
                {
                    ["status"] = "available",
                    ["holderUid"] = null,
                    ["holderName"] = null,
                });

        public async Task AddConditionNoteAsync(string equipmentId, UserProfile author, EquipmentCondition condition, string message)
        {
            var trimmed = (message ?? string.Empty).Trim();
            if (trimmed.Length == 0 || trimmed.Length > ConditionNote.MaxMessageLength)
                throw new ArgumentException($"A note must be 1 to {ConditionNote.MaxMessageLength} characters.", nameof(message));

            var noteRef = EquipmentCollection.Document(equipmentId).Collection(FirestorePaths.ConditionNotes).Document();
            await noteRef.SetAsync(new Dictionary<string, object>
            {
                ["authorUid"] = author.Uid,
                ["authorName"] = author.DisplayName,
                ["condition"] = FirestoreMapping.ToWire(condition),
                ["message"] = trimmed,
                ["createdAt"] = FieldValue.ServerTimestamp,
            });

            var current = await GetAsync(equipmentId);
            if (current != null && current.Condition != condition)
            {
                await ChangeWithLog(equipmentId, author, "condition",
                    _ => EquipmentPolicy.CanWriteConditionNote(author),
                    new Dictionary<string, object> { ["condition"] = FirestoreMapping.ToWire(condition) });
            }
        }

        private Task ChangeWithLog(
            string equipmentId, UserProfile user, string action,
            Func<Equipment, bool> isAllowed, Dictionary<string, object> changes)
        {
            var itemRef = EquipmentCollection.Document(equipmentId);
            var logRef = Logs.Document();

            return _db.RunTransactionAsync(async transaction =>
            {
                var snapshot = await transaction.GetSnapshotAsync(itemRef);
                if (!snapshot.Exists) throw new InvalidOperationException("This tool no longer exists.");

                // Checked inside the transaction so two people tapping "Issue" at once
                // cannot both win. The rules check again on the server.
                var current = FirestoreMapping.ToEquipment(snapshot);
                if (!isAllowed(current)) throw new InvalidOperationException("This action is no longer possible. Refresh and try again.");

                transaction.Set(logRef, new Dictionary<string, object>
                {
                    ["equipmentId"] = equipmentId,
                    ["userUid"] = user.Uid,
                    ["userName"] = user.DisplayName,
                    ["action"] = action,
                    ["locationId"] = current.LocationId,
                    ["at"] = FieldValue.ServerTimestamp,
                });

                var update = new Dictionary<string, object>(changes)
                {
                    ["lastLogId"] = logRef.Id,
                    ["updatedAt"] = FieldValue.ServerTimestamp,
                    ["updatedBy"] = user.Uid,
                };
                transaction.Update(itemRef, update);
            });
        }

        private sealed class ListenerHandle : IDisposable
        {
            private ListenerRegistration _registration;
            public ListenerHandle(ListenerRegistration registration) => _registration = registration;
            public void Dispose()
            {
                _registration?.Stop();
                _registration = null;
            }
        }
    }
}
