using System;
using GP.Core.Services;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
    /// <summary>
    /// Signing in. Forgiving on purpose: spaces around the email are dropped, an empty box is named
    /// and gets the cursor, what was typed stays after a failed try, and every failure says what to
    /// do next without saying whether the email exists.
    /// </summary>
    public sealed class LoginScreen : ScreenController
    {
        private readonly ScreenServices _services;
        private TextField _email;
        private TextField _password;
        private Button _showPassword;
        private Toggle _remember;
        private Label _error;
        private Button _signIn;
        private bool _busy;

        public LoginScreen(ScreenServices services) => _services = services;

        protected override void Bind()
        {
            _email = Q<TextField>("email");
            _password = Q<TextField>("password");
            _showPassword = Q<Button>("show-password");
            _remember = Q<Toggle>("remember-me");
            _error = Q<Label>("error");
            _signIn = Q<Button>("sign-in");

            _signIn.clicked += SignIn;
            _showPassword.clicked += () =>
            {
                SetPasswordShown(_password.isPasswordField);
                _password.Focus();
            };
            // Return moves on like a paper form: from the email to the password, from there to signing in.
            _email.RegisterCallback<KeyDownEvent>(e =>
            {
                if (IsReturn(e)) _password.Focus();
            });
            _password.RegisterCallback<KeyDownEvent>(e =>
            {
                if (IsReturn(e)) SignIn();
            });
        }

        public override void OnShow(object argument)
        {
            _email.value = _services.Session.PrefilledEmail;
            _remember.value = !string.IsNullOrEmpty(_email.value);
            _password.value = string.Empty;
            SetPasswordShown(false);
            ShowError(argument is SignedOutNotice
                ? "You've been signed out. Sign in again to carry on. If this keeps happening, ask your admin."
                : argument is ResumeFailedNotice
                    ? "We couldn't check your sign-in. Check the phone's internet, then sign in again."
                    : null);
        }

        private static bool IsReturn(KeyDownEvent e) =>
            e.keyCode == UnityEngine.KeyCode.Return || e.keyCode == UnityEngine.KeyCode.KeypadEnter;

        public override void OnHide()
        {
            // Do not leave the password sitting in memory on a hidden screen.
            _password.value = string.Empty;
            SetPasswordShown(false);
        }

        private void SetPasswordShown(bool shown)
        {
            _password.isPasswordField = !shown;
            _showPassword.text = shown ? "Hide" : "Show";
        }

        private async void SignIn()
        {
            // Return in the password box still works while the button is greyed out; without this a
            // second sign-in started while the first was running.
            if (_busy) return;
            var email = _email.value?.Trim() ?? string.Empty;
            if (email.Length == 0)
            {
                ShowError("Type your email first.");
                _email.Focus();
                return;
            }
            if (string.IsNullOrEmpty(_password.value))
            {
                ShowError("Type your password.");
                _password.Focus();
                return;
            }

            _busy = true;
            _signIn.SetEnabled(false);
            // A greyed button alone looks stuck on a slow connection.
            _signIn.text = "Signing in…";
            ShowError(null);
            try
            {
                _services.CurrentUser = await _services.Session.SignInAsync(email, _password.value, _remember.value);
                Router.Navigate(ScreenId.Home, clearHistory: true);
            }
            catch (AuthException e)
            {
                ShowError(MessageFor(e.Reason));
            }
            catch (Exception)
            {
                ShowError(MessageFor(AuthFailure.Unknown));
            }
            finally
            {
                _busy = false;
                _signIn.text = "Sign in";
                _signIn.SetEnabled(true);
            }
        }

        private void ShowError(string message)
        {
            _error.text = message ?? string.Empty;
            SetVisible(_error, !string.IsNullOrEmpty(message));
        }

        private static string MessageFor(AuthFailure reason) => reason switch
        {
            AuthFailure.InvalidCredentials => "That email or password isn't right. Check them and try again.",
            AuthFailure.AccountDisabled => "This account is turned off. Ask your admin to turn it back on.",
            AuthFailure.NoProfile => "Your account isn't ready yet. Ask your admin to finish setting it up.",
            AuthFailure.TooManyAttempts => "Too many tries. Wait a few minutes, then try again.",
            AuthFailure.Network => FailureText.NoConnection,
            _ => "We couldn't sign you in. Wait a moment, then try again.",
        };
    }
}
