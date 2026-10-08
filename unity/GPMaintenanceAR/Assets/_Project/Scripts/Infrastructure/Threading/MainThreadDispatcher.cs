using System;
using System.Collections.Concurrent;
using UnityEngine;

namespace GP.Infrastructure.Threading
{
    /// <summary>
    /// Android calls our Bluetooth and permission callbacks on its own threads, and Unity objects may
    /// only be touched on the main thread. Callbacks drop work in this queue; Update runs it.
    /// </summary>
    public sealed class MainThreadDispatcher : MonoBehaviour
    {
        private static MainThreadDispatcher _instance;
        private readonly ConcurrentQueue<Action> _queue = new ConcurrentQueue<Action>();

        public static void Post(Action work)
        {
            if (work == null) return;
            if (_instance == null)
            {
                Debug.LogWarning("MainThreadDispatcher is missing from the scene; dropping a callback.");
                return;
            }
            _instance._queue.Enqueue(work);
        }

        private void Awake()
        {
            if (_instance != null && _instance != this)
            {
                Destroy(gameObject);
                return;
            }
            _instance = this;
            DontDestroyOnLoad(gameObject);
        }

        private void Update()
        {
            while (_queue.TryDequeue(out var work))
            {
                try { work(); }
                catch (Exception e) { Debug.LogException(e); }
            }
        }

        private void OnDestroy()
        {
            if (_instance == this) _instance = null;
        }
    }
}
