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

        public async Task<Equipment> FindByBeaconAsync(string normalizedBeaconId)
        {
            var link = await _db.Collection(FirestorePaths.Beacons).Document(normalizedBeaconId).GetSnapshotAsync();
            if (!link.Exists || !link.TryGetValue<string>("equipmentId", out var equipmentId)) return null;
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
                _ => new Dictionary<string, object>
                {
                    ["status"] = "issued",
                    ["holderUid"] = user.Uid,
                    ["holderName"] = user.DisplayName,
                });

        public Task ReturnAsync(string equipmentId, UserProfile user) =>
            ChangeWithLog(equipmentId, user, "return",
                current => EquipmentPolicy.CanReturn(current, user),
                // Whoever had it becomes the last user, so the next holder sees who had it before them.
                current => new Dictionary<string, object>
                {
                    ["status"] = "available",
                    ["holderUid"] = null,
                    ["holderName"] = null,
                    ["lastUserUid"] = current.HolderUid,
                    ["lastUserName"] = current.HolderName,
                });

        public Task AddConditionNoteAsync(string equipmentId, UserProfile author, EquipmentCondition condition, string message)
        {
            var text = ConditionNote.NormalizeMessage(message);
            if (!EquipmentPolicy.CanWriteConditionNote(author))
                throw new InvalidOperationException("Only technicians can write condition notes.");

            var itemRef = EquipmentCollection.Document(equipmentId);
            var noteRef = itemRef.Collection(FirestorePaths.ConditionNotes).Document();
            var logRef = Logs.Document();
            var wireCondition = FirestoreMapping.ToWire(condition);

            // One transaction for the note and, when the condition changes, the change and its log.
            // The rules require the note to match the tool's condition after the write, so the badge
            // and the latest note never disagree, and a failed save leaves nothing half-written.
            return _db.RunTransactionAsync(async transaction =>
            {
                var snapshot = await transaction.GetSnapshotAsync(itemRef);
                if (!snapshot.Exists) throw new InvalidOperationException("This tool no longer exists.");
                var current = FirestoreMapping.ToEquipment(snapshot);

                transaction.Set(noteRef, new Dictionary<string, object>
                {
                    ["authorUid"] = author.Uid,
                    ["authorName"] = author.DisplayName,
                    ["condition"] = wireCondition,
                    ["message"] = text,
                    ["createdAt"] = FieldValue.ServerTimestamp,
                });

                if (current.Condition != condition)
                {
                    LogAndUpdate(transaction, itemRef, logRef, author, "condition", current.LocationId,
                        new Dictionary<string, object> { ["condition"] = wireCondition });
                }
            });
        }

        private Task ChangeWithLog(
            string equipmentId, UserProfile user, string action,
            Func<Equipment, bool> isAllowed, Func<Equipment, Dictionary<string, object>> changes)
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

                LogAndUpdate(transaction, itemRef, logRef, user, action, current.LocationId, changes(current));
            });
        }

        // The new tracking log and the tool pointing at it (lastLogId). The log copies the tool's
        // stored place, which the rules compare.
        private static void LogAndUpdate(
            Transaction transaction, DocumentReference itemRef, DocumentReference logRef,
            UserProfile user, string action, string locationId, Dictionary<string, object> changes)
        {
            transaction.Set(logRef, new Dictionary<string, object>
            {
                ["equipmentId"] = itemRef.Id,
                ["userUid"] = user.Uid,
                ["userName"] = user.DisplayName,
                ["action"] = action,
                ["locationId"] = locationId,
                ["at"] = FieldValue.ServerTimestamp,
            });

            var update = new Dictionary<string, object>(changes)
            {
                ["lastLogId"] = logRef.Id,
                ["updatedAt"] = FieldValue.ServerTimestamp,
                ["updatedBy"] = user.Uid,
            };
            transaction.Update(itemRef, update);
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
