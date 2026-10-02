# Security policy

## Reporting a problem

If you find a security issue, do not open a public issue. Message the project owner
directly with what you found and how to reproduce it.

## What we protect and how

The full threat model is in [docs/security/threat-model.md](docs/security/threat-model.md).
In short:

- **Access control lives on the server.** Firestore Security Rules decide every read and
  write. The app and dashboard hide buttons a user cannot use, but that is convenience,
  not security. The rules have their own test suite in `firebase/tests`.
- **No passwords on the device.** Firebase Auth keeps a session token in the app's private
  storage. "Remember me" stores only the email address.
- **No secrets in git.** `google-services.json`, `.env*`, keystores and service-account keys
  are in `.gitignore`, and CI runs gitleaks on every push.
- **Dependencies are watched.** Dependabot opens weekly update PRs and CI fails on known
  high-severity vulnerabilities in shipped code.

## Supported versions

Only the latest `main` is supported while the project is in development.
