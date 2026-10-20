using System;
using GP.Core.Services;
using UnityEngine.UIElements;

namespace GP.UI.Screens
{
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
            _password.RegisterCallback<KeyDownEvent>(e =>
            {
                if (e.keyCode == UnityEngine.KeyCode.Return) SignIn();
            });
        }

        public override void OnShow(object argument)
        {
            _email.value = _services.Session.PrefilledEmail;
            _remember.value = !string.IsNullOrEmpty(_email.value);
            _password.value = string.Empty;
            SetPasswordShown(false);
            ShowError(argument is SignedOutNotice
                ? "You were signed out: your session ended or the account was switched off. Sign in again, or ask your admin."
                : null);
        }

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
            if (email.Length == 0 || string.IsNullOrEmpty(_password.value))
            {
                ShowError("Enter your email and password.");
                return;
            }

            _busy = true;
            _signIn.SetEnabled(false);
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
            AuthFailure.InvalidCredentials => "That email and password don't match. Check them and try again.",
            AuthFailure.AccountDisabled => "This account is turned off. Ask your admin to turn it back on.",
            AuthFailure.NoProfile => "Your account isn't set up in GP yet. Ask your admin to add you.",
            AuthFailure.TooManyAttempts => "Too many tries. Wait a few minutes, then try again.",
            AuthFailure.Network => "No connection. Move to better signal and try again.",
            _ => "Couldn't sign in. Try again.",
        };
    }
}
