#if GP_FIREBASE_MESSAGING
using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Firebase.Firestore;
using Firebase.Messaging;
using GP.Core.Domain;
using GP.Core.Push;
using GP.Core.Services;
using UnityEngine;

namespace GP.Firebase
{
    /// <summary>
    /// Check alerts through Firebase Cloud Messaging. A technician's or admin's phone keeps one document,
    /// <c>pushTokens/{uid}_{device}</c> = {uid, token, platform, updatedAt}, which the alert service reads to
    /// know where to send. Written at sign-in and again whenever FCM hands out a new token; deleted at
    /// sign-out. Messages and taps come in through <see cref="AlertReceived"/>.
    /// Only on Android and iOS: in the Editor nothing is registered and nothing arrives.
    /// </summary>
    public sealed class FirebasePushService : IPushService, IDisposable
    {
        private readonly FirebaseFirestore _db = FirebaseFirestore.DefaultInstance;
        private readonly string _device;
        private readonly string _platform;
        private readonly object _gate = new object();

        private string _token;
        private string _writtenToken;
        private UserProfile _user;
        private Action<CheckAlert> _alertReceived;
        private CheckAlert _undelivered;

        /// <param name="device">This installation's id, already cleaned to <c>[A-Za-z0-9-]{1,64}</c>.</param>
        public FirebasePushService(string device)
        {
            _device = PushDevice.IsValidDevice(device) ? device : null;
            _platform = PushPolicy.Platform(Application.platform == RuntimePlatform.Android, Application.platform == RuntimePlatform.IPhonePlayer);
            if (_platform == null) return;
            // Subscribing starts FCM on the phone. MessageReceived is hooked up at start-up, not at sign-in,
            // so the tap that started the app is not missed.
#pragma warning disable CS0618 // 13.16 marks the token API deprecated (installation ids); the alert service sends to tokens.
            FirebaseMessaging.TokenReceived += OnTokenReceived;
#pragma warning restore CS0618
            FirebaseMessaging.MessageReceived += OnMessageReceived;
        }

        /// <summary>
        /// Raised on FCM's thread. An alert that arrives before anyone listens (the tap that started the
        /// app, during start-up) is kept and handed to the first listener.
        /// </summary>
        public event Action<CheckAlert> AlertReceived
        {
            add
            {
                CheckAlert waiting;
                lock (_gate)
                {
                    _alertReceived += value;
                    waiting = _undelivered;
                    _undelivered = null;
                }
                if (waiting != null) value?.Invoke(waiting);
            }
            remove
            {
                lock (_gate) _alertReceived -= value;
            }
        }

        public async Task RegisterAsync(UserProfile user)
        {
            if (_platform == null || _device == null || !PushPolicy.ShouldRegister(user)) return;
            string token;
            lock (_gate)
            {
                _user = user;
                token = _token;
            }
            if (!PushDevice.IsValidToken(token))
            {
#pragma warning disable CS0618
                token = await FirebaseMessaging.GetTokenAsync();
#pragma warning restore CS0618
            }
            if (!PushDevice.IsValidToken(token)) throw new InvalidOperationException("FCM gave no usable token.");
            lock (_gate)
            {
                // Signed out while the token was on its way: write nothing.
                if (_user == null || _user.Uid != user.Uid) return;
                // A newer token from TokenReceived wins over the one GetTokenAsync answered with.
                if (PushDevice.IsValidToken(_token)) token = _token;
                else _token = token;
            }
            await WriteAsync(user.Uid, token);
        }

        public async Task UnregisterAsync(string uid)
        {
            lock (_gate)
            {
                if (_user != null && _user.Uid == uid) _user = null;
                _writtenToken = null;
            }
            var id = _platform == null ? null : PushDevice.DocumentId(uid, _device);
            if (id == null) return;
            await _db.Collection(FirestorePaths.PushTokens).Document(id).DeleteAsync();
        }

        private async Task WriteAsync(string uid, string token)
        {
            var id = PushDevice.DocumentId(uid, _device);
            if (id == null) return;
            // Exactly these four fields: firestore.rules refuses anything else.
            await _db.Collection(FirestorePaths.PushTokens).Document(id).SetAsync(new Dictionary<string, object>
            {
                ["uid"] = uid,
                ["token"] = token,
                ["platform"] = _platform,
                ["updatedAt"] = FieldValue.ServerTimestamp,
            });
            lock (_gate) _writtenToken = token;
        }

#pragma warning disable CS0618
        private void OnTokenReceived(object sender, TokenReceivedEventArgs e)
#pragma warning restore CS0618
        {
            var token = e?.Token;
            if (!PushDevice.IsValidToken(token)) return;
            UserProfile user;
            lock (_gate)
            {
                _token = token;
                user = _user;
                // FCM repeats the cached token at every start; only a new one needs writing.
                if (user == null || token == _writtenToken) return;
            }
            RewriteAsync(user.Uid, token);
        }

        private async void RewriteAsync(string uid, string token)
        {
            try
            {
                await WriteAsync(uid, token);
            }
            catch (Exception e)
            {
                Debug.LogWarning($"GP: couldn't save the new alert token ({e.GetType().Name}); it is saved at the next sign-in.");
            }
        }

        private void OnMessageReceived(object sender, MessageReceivedEventArgs e)
        {
            try
            {
                var message = e?.Message;
                if (message == null) return;
                var alert = CheckAlert.FromMessage(message.Data, message.Notification?.Title, message.Notification?.Body, message.NotificationOpened);
                if (alert == null) return;
                Action<CheckAlert> listeners;
                lock (_gate)
                {
                    listeners = _alertReceived;
                    if (listeners == null) _undelivered = alert;
                }
                listeners?.Invoke(alert);
            }
            catch (Exception ex)
            {
                Debug.LogException(ex);
            }
        }

        public void Dispose()
        {
            if (_platform == null) return;
#pragma warning disable CS0618
            FirebaseMessaging.TokenReceived -= OnTokenReceived;
#pragma warning restore CS0618
            FirebaseMessaging.MessageReceived -= OnMessageReceived;
        }
    }
}
#endif
