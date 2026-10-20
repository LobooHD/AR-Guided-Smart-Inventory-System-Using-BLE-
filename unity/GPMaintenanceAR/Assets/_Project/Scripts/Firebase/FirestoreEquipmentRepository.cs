using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Firebase.Extensions;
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
    /// Firestore errors leave this class as <see cref="RepositoryException"/>, so screens can say
    /// what went wrong (FailureText) without knowing Firebase.
    /// </summary>
    public sealed class FirestoreEquipmentRepository : IEquipmentRepository
    {
        private readonly FirebaseFirestore _db = FirebaseFirestore.DefaultInstance;

        private CollectionReference EquipmentCollection => _db.Collection(FirestorePaths.Equipment);
        private CollectionReference Logs => _db.Collection(FirestorePaths.TrackingLogs);

        public IDisposable WatchAll(Action<IReadOnlyList<Equipment>> onChanged, Action<Exception> onError)
        {
            ListenerHandle handle = null;
            // No orderBy("name") in the query: Firestore leaves out every document without the ordered
            // field, so a tool added in the console without a name would silently be missing. Sorted
            // here instead, like the dashboard.
            var registration = EquipmentCollection.Listen(snapshot =>
            {
                if (handle != null && handle.Stopped) return;
                try
                {
                    onChanged(snapshot.Documents.Select(FirestoreMapping.ToEquipment)
                        .OrderBy(e => e.Name, StringComparer.OrdinalIgnoreCase)
                        .ThenBy(e => e.Id, StringComparer.Ordinal)
                        .ToList());
                }
                catch (Exception e)
                {
                    onError?.Invoke(e);
                }
            });
            handle = new ListenerHandle(registration);

            // The Unity SDK has no error callback on Listen: when the server stops a listener (permission
            // denied once the account is switched off or loses its role) only this task faults. Without
            // this the screens kept showing the last list as if it were still live.
            registration.ListenerTask.ContinueWithOnMainThread(task =>
            {
                if (task.IsFaulted && !handle.Stopped) onError?.Invoke(Translate(task.Exception));
            });
            return handle;
        }

        public Task<Equipment> GetAsync(string equipmentId) => Guard(async () =>
        {
            var snapshot = await EquipmentCollection.Document(equipmentId).GetSnapshotAsync();
            return snapshot.Exists ? FirestoreMapping.ToEquipment(snapshot) : null;
        });

        public Task<Equipment> FindByBeaconAsync(string normalizedBeaconId) => Guard(async () =>
        {
            var link = await _db.Collection(FirestorePaths.Beacons).Document(normalizedBeaconId).GetSnapshotAsync();
            if (!link.Exists || !link.TryGetValue<string>("equipmentId", out var equipmentId) || string.IsNullOrEmpty(equipmentId))
                return null;
            var item = await GetAsync(equipmentId);
            // The link and the tool must agree. The rules keep them so for app and dashboard writes, but
            // not for console edits, and a stale link would open another tool's page.
            return item != null && item.BeaconId == normalizedBeaconId ? item : null;
        });

        public Task<IReadOnlyList<ConditionNote>> GetLatestNotesAsync(string equipmentId, int count) => Guard(async () =>
        {
            var snapshot = await EquipmentCollection.Document(equipmentId)
                .Collection(FirestorePaths.ConditionNotes)
                .OrderByDescending("createdAt")
                .Limit(count)
                .GetSnapshotAsync();
            return (IReadOnlyList<ConditionNote>)snapshot.Documents.Select(FirestoreMapping.ToNote).ToList();
        });

        public Task<StorageLocation> GetLocationAsync(string locationId) => Guard(async () =>
        {
            if (string.IsNullOrEmpty(locationId)) return null;
            var snapshot = await _db.Collection(FirestorePaths.Locations).Document(locationId).GetSnapshotAsync();
            return snapshot.Exists ? FirestoreMapping.ToLocation(snapshot) : null;
        });

        public Task IssueAsync(string equipmentId, UserProfile user) =>
            ChangeWithLog(equipmentId, user, "issue",
                (current, me) => EquipmentPolicy.CanIssue(current, me),
                (_, me) => new Dictionary<string, object>
                {
                    ["status"] = "issued",
                    ["holderUid"] = me.Uid,
                    ["holderName"] = me.DisplayName,
                });

        public Task ReturnAsync(string equipmentId, UserProfile user) =>
            ChangeWithLog(equipmentId, user, "return",
                (current, me) => EquipmentPolicy.CanReturn(current, me),
                // Whoever had it becomes the last user, so the next holder sees who had it before them.
                (current, _) => new Dictionary<string, object>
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
            var userRef = UserRef(author);
            var wireCondition = FirestoreMapping.ToWire(condition);

            // One transaction for the note and, when the condition changes, the change and its log.
            // The rules require the note to match the tool's condition after the write, so the badge
            // and the latest note never disagree, and a failed save leaves nothing half-written.
            return Guard(() => _db.RunTransactionAsync(async transaction =>
            {
                var snapshot = await transaction.GetSnapshotAsync(itemRef);
                if (!snapshot.Exists) throw new InvalidOperationException("This tool no longer exists.");
                var me = await SignerAsync(transaction, userRef);
                if (!EquipmentPolicy.CanWriteConditionNote(me))
                    throw new InvalidOperationException("Only technicians can write condition notes.");
                var current = FirestoreMapping.ToEquipment(snapshot);

                transaction.Set(noteRef, new Dictionary<string, object>
                {
                    ["authorUid"] = me.Uid,
                    ["authorName"] = me.DisplayName,
                    ["condition"] = wireCondition,
                    ["message"] = text,
                    ["createdAt"] = FieldValue.ServerTimestamp,
                });

                if (current.Condition != condition)
                {
                    LogAndUpdate(transaction, itemRef, logRef, me, "condition", current.LocationId,
                        new Dictionary<string, object> { ["condition"] = wireCondition });
                }
            }));
        }

        private Task ChangeWithLog(
            string equipmentId, UserProfile user, string action,
            Func<Equipment, UserProfile, bool> isAllowed, Func<Equipment, UserProfile, Dictionary<string, object>> changes)
        {
            var itemRef = EquipmentCollection.Document(equipmentId);
            var logRef = Logs.Document();
            var userRef = UserRef(user);

            return Guard(() => _db.RunTransactionAsync(async transaction =>
            {
                var snapshot = await transaction.GetSnapshotAsync(itemRef);
                if (!snapshot.Exists) throw new InvalidOperationException("This tool no longer exists.");
                var me = await SignerAsync(transaction, userRef);

                // Checked inside the transaction so two people tapping "Issue" at once
                // cannot both win. The rules check again on the server.
                var current = FirestoreMapping.ToEquipment(snapshot);
                if (!isAllowed(current, me)) throw new InvalidOperationException("This tool just changed. Check it below and try again.");

                LogAndUpdate(transaction, itemRef, logRef, me, action, current.LocationId, changes(current, me));
            }));
        }

        private DocumentReference UserRef(UserProfile user)
        {
            if (user == null || string.IsNullOrEmpty(user.Uid)) throw new RepositoryException(RepositoryFailure.NotAllowed);
            return _db.Collection(FirestorePaths.Users).Document(user.Uid);
        }

        // The rules compare the names on a log, a note and a holder with the profile as it is now, and
        // refuse a switched-off account. Reading the profile in the transaction means a rename, a role
        // change or a switch-off by an admin since sign-in gives a clear answer, not a refused write.
        private static async Task<UserProfile> SignerAsync(Transaction transaction, DocumentReference userRef)
        {
            var snapshot = await transaction.GetSnapshotAsync(userRef);
            var profile = snapshot.Exists ? FirestoreMapping.ToUser(snapshot) : null;
            if (profile == null || !profile.Active) throw new RepositoryException(RepositoryFailure.NotAllowed);
            return profile;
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

        // Firestore's errors in words the screens understand (see FailureText).
        private static async Task<T> Guard<T>(Func<Task<T>> work)
        {
            try
            {
                return await work();
            }
            catch (Exception e) when (FindFirestore(e) != null)
            {
                throw Translate(e);
            }
        }

        private static async Task Guard(Func<Task> work)
        {
            try
            {
                await work();
            }
            catch (Exception e) when (FindFirestore(e) != null)
            {
                throw Translate(e);
            }
        }

        private static Exception Translate(Exception e)
        {
            var firestore = FindFirestore(e);
            if (firestore == null) return e;
            var reason = firestore.ErrorCode switch
            {
                FirestoreError.Unavailable => RepositoryFailure.Network,
                FirestoreError.DeadlineExceeded => RepositoryFailure.Network,
                FirestoreError.PermissionDenied => RepositoryFailure.NotAllowed,
                FirestoreError.Unauthenticated => RepositoryFailure.NotAllowed,
                FirestoreError.Aborted => RepositoryFailure.Conflict,
                FirestoreError.NotFound => RepositoryFailure.NotFound,
                _ => RepositoryFailure.Unknown,
            };
            return new RepositoryException(reason, firestore);
        }

        private static FirestoreException FindFirestore(Exception e)
        {
            while (e is AggregateException aggregate && aggregate.InnerExceptions.Count == 1) e = aggregate.InnerExceptions[0];
            return e as FirestoreException;
        }

        private sealed class ListenerHandle : IDisposable
        {
            private ListenerRegistration _registration;
            public ListenerHandle(ListenerRegistration registration) => _registration = registration;

            /// <summary>True once the screen let go; nothing may reach it after that.</summary>
            public bool Stopped { get; private set; }

            public void Dispose()
            {
                Stopped = true;
                _registration?.Stop();
                _registration = null;
            }
        }
    }
}
