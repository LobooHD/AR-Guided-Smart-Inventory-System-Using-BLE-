using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Firebase.Extensions;
using Firebase.Firestore;
using GP.Core.Domain;
using GP.Core.Services;

namespace GP.Firebase
{
    /// <summary>
    /// Maintenance checks against Firestore (aiInspections, aiReferences). The phone writes only the
    /// request: tool, photo, who sent it, state "pending". The assistant's account on the PC writes
    /// the label and a technician the note; firestore.rules lets each write only its own part.
    /// </summary>
    public sealed class FirestoreChecksRepository : IChecksRepository
    {
        private readonly FirebaseFirestore _db = FirebaseFirestore.DefaultInstance;

        public async Task<string> SubmitAsync(string equipmentId, UserProfile user, byte[] jpeg)
        {
            if (user == null || string.IsNullOrEmpty(user.Uid)) throw new RepositoryException(RepositoryFailure.NotAllowed);
            if (jpeg == null || jpeg.Length == 0 || jpeg.Length > MaintenanceCheck.MaxPhotoBytes)
                throw new ArgumentException("The photo is too large to send. Try again.");
            try
            {
                var added = await _db.Collection(FirestorePaths.AiInspections).AddAsync(new Dictionary<string, object>
                {
                    ["equipmentId"] = equipmentId,
                    ["photo"] = Blob.CopyFrom(jpeg),
                    ["requestedBy"] = user.Uid,
                    ["requestedByName"] = user.DisplayName,
                    ["state"] = "pending",
                    ["createdAt"] = FieldValue.ServerTimestamp,
                });
                return added.Id;
            }
            catch (Exception e) when (FindFirestore(e) != null)
            {
                throw Translate(e);
            }
        }

        public IDisposable Watch(string checkId, Action<MaintenanceCheck> onChanged, Action<Exception> onError)
        {
            var stopped = false;
            var registration = _db.Collection(FirestorePaths.AiInspections).Document(checkId).Listen(snapshot =>
            {
                if (stopped) return;
                if (!snapshot.Exists)
                {
                    // Only the server can say a check is gone; the phone's copy may simply not have it yet.
                    if (!snapshot.Metadata.IsFromCache) onError?.Invoke(new RepositoryException(RepositoryFailure.NotFound));
                    return;
                }
                try
                {
                    var d = snapshot.ToDictionary();
                    onChanged(new MaintenanceCheck(
                        snapshot.Id,
                        Text(d, "equipmentId"),
                        MaintenanceCheck.ParseState(Text(d, "state")),
                        MaintenanceCheck.ParseVerdict(Text(d, "verdict")),
                        Text(d, "aiSaw"),
                        Text(d, "note"),
                        Text(d, "reviewedByName"),
                        d.TryGetValue("photo", out var photo) && photo is Blob blob ? blob.ToBytes() : null));
                }
                catch (Exception e)
                {
                    onError?.Invoke(e);
                }
            });
            // The Unity SDK has no error callback on Listen; a stopped listener only faults this task.
            registration.ListenerTask.ContinueWithOnMainThread(task =>
            {
                if (task.IsFaulted && !stopped) onError?.Invoke(Translate(task.Exception));
            });
            return new Stop(() =>
            {
                stopped = true;
                registration.Stop();
            });
        }

        public async Task<string> GetInstructionsAsync(string equipmentId)
        {
            try
            {
                var snapshot = await _db.Collection(FirestorePaths.AiReferences).Document(equipmentId).GetSnapshotAsync();
                return snapshot.Exists && snapshot.TryGetValue<string>("instructions", out var text) ? text ?? string.Empty : string.Empty;
            }
            catch (Exception e) when (FindFirestore(e) != null)
            {
                throw Translate(e);
            }
        }

        private static string Text(IDictionary<string, object> d, string key) =>
            d.TryGetValue(key, out var v) && v is string s ? s : string.Empty;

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

        private sealed class Stop : IDisposable
        {
            private Action _stop;
            public Stop(Action stop) => _stop = stop;

            public void Dispose()
            {
                _stop?.Invoke();
                _stop = null;
            }
        }
    }
}
