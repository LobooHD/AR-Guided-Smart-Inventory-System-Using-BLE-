using System;
using System.Collections.Generic;
using Firebase.Extensions;
using Firebase.Firestore;
using GP.Core.Domain;
using GP.Core.Services;

namespace GP.Firebase
{
    /// <summary>
    /// Live reads of toolPositions and rooms, written only by the locating service in
    /// receivers/service (ADR 0006). The app never writes either; the rules refuse it anyway.
    /// </summary>
    public sealed class FirestorePositionsRepository : IPositionsRepository
    {
        private readonly FirebaseFirestore _db = FirebaseFirestore.DefaultInstance;

        public IDisposable WatchPosition(string normalizedBeaconId, Action<ToolPosition, bool> onChanged, Action<Exception> onError)
        {
            var doc = _db.Collection(FirestorePaths.ToolPositions).Document(normalizedBeaconId);
            // Metadata changes too: going offline changes nothing in the document, only where it comes
            // from, and without them the card would blame the receivers for the phone's lost signal.
            return Listen<DocumentSnapshot>(callback => doc.Listen(MetadataChanges.Include, callback),
                snapshot => onChanged(snapshot.Exists ? FirestoreMapping.ToPosition(snapshot) : null, snapshot.Metadata.IsFromCache),
                onError);
        }

        public IDisposable WatchRooms(Action<IReadOnlyDictionary<string, RoomPlan>> onChanged, Action<Exception> onError)
        {
            return Listen<QuerySnapshot>(_db.Collection(FirestorePaths.Rooms).Listen, snapshot =>
            {
                var rooms = new Dictionary<string, RoomPlan>();
                foreach (var doc in snapshot.Documents)
                {
                    var room = FirestoreMapping.ToRoomPlan(doc);
                    if (room != null) rooms[doc.Id] = room;
                }
                onChanged(rooms);
            }, onError);
        }

        // Same shape as the equipment listener: a fault in the listener task is the only sign the
        // server stopped it (rules refused the read), so it is passed on as a repository error.
        private static IDisposable Listen<T>(Func<Action<T>, ListenerRegistration> listen, Action<T> onSnapshot, Action<Exception> onError)
        {
            Handle handle = null;
            var registration = listen(snapshot =>
            {
                if (handle != null && handle.Stopped) return;
                try
                {
                    onSnapshot(snapshot);
                }
                catch (Exception e)
                {
                    onError?.Invoke(e);
                }
            });
            handle = new Handle(registration);
            registration.ListenerTask.ContinueWithOnMainThread(task =>
            {
                if (!task.IsFaulted || handle.Stopped) return;
                var firestore = task.Exception?.GetBaseException() as FirestoreException;
                onError?.Invoke(firestore != null && firestore.ErrorCode == FirestoreError.PermissionDenied
                    ? new RepositoryException(RepositoryFailure.NotAllowed, firestore)
                    : new RepositoryException(RepositoryFailure.Network, task.Exception));
            });
            return handle;
        }

        private sealed class Handle : IDisposable
        {
            private ListenerRegistration _registration;
            public Handle(ListenerRegistration registration) => _registration = registration;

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
