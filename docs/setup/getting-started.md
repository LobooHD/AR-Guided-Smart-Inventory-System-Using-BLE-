# Getting started

What to install and run, in order. Windows, macOS and Linux all work.

## 1. Tools

| Tool | Version | For |
|---|---|---|
| Unity Hub + **Unity 6.3 LTS** (6000.3.x) with **Android Build Support** (SDK, NDK, OpenJDK) | 6000.3 | The app |
| Android Studio | latest stable | Building the native plugin |
| Node.js | 22.12 or newer | Firebase tools, dashboard |
| Java (Temurin) | 21 | Firestore emulator |
| .NET SDK | 8 | Running core tests without Unity (optional) |
| Git + **Git LFS** | any recent | `git lfs install` once |

## 2. Firebase emulator and seed data

```bash
cd firebase
npm ci
npm run emulators          # leave running; UI at http://127.0.0.1:4000
# in a second terminal
cd firebase && npm run seed
```

Emulator logins: `admin@gp.test`, `tech@gp.test`, `employee1@gp.test`, `employee2@gp.test`,
password `emulator-only-Passw0rd!`. This password only exists in the emulator; the seed
script refuses to use it against a real project.

## 3. Dashboard

```bash
cd dashboard
cp .env.example .env.local   # keep VITE_USE_EMULATORS=true for local work
npm ci
npm run dev                  # http://127.0.0.1:5173
```

## 4. Unity app

1. Unity Hub > Add > `unity/GPMaintenanceAR`. Open with 6000.3 LTS.
2. Let packages import (AR Foundation and ARCore 6.6.2).
3. **Edit > Project Settings > XR Plug-in Management > Android**: tick **Google ARCore**.
4. **Player > Android**: Minimum API 24, Scripting Backend IL2CPP, Target ARM64.
5. Menu **GP > Build Main Scene**. This creates `Scenes/Main.unity`.
6. Create a reference image library (Assets > Create > XR > Reference Image Library), add
   your printed marker image named `gp-storage-marker` with its real width, and assign the
   library to the **AR Tracked Image Manager** on XR Origin.
7. Press Play. Without Firebase the Editor uses demo data; sign in as `tech@x` with any
   6+ character password to see the technician view.

### Adding Firebase to Unity

1. Create a Firebase project, add an Android app with your package name.
2. Download `google-services.json` into `unity/GPMaintenanceAR/Assets/` (it is git-ignored).
3. Download the Firebase Unity SDK 13.x tarballs for **App, Auth and Firestore** into
   `unity/GPMaintenanceAR/ThirdParty/` and add them with Package Manager > + > Add package
   from tarball.
4. The `GP_FIREBASE` define switches on by itself when the SDK is installed as tarballs
   (UPM packages). If you imported the older `.unitypackage` files instead, add `GP_FIREBASE`
   under **Player > Other Settings > Scripting Define Symbols**.
5. The Firebase SDK also installs the External Dependency Manager. It reads
   `Editor/GPNativeDependencies.xml` and adds the Kotlin runtime the native plugin needs.
   Run **Assets > External Dependency Manager > Android Resolver > Force Resolve** once.

## 5. Android native plugin

```bash
cd android/gp-native
./gradlew :nativebridge:assembleRelease
```

Copy `nativebridge/build/outputs/aar/nativebridge-release.aar` to
`unity/GPMaintenanceAR/Assets/Plugins/Android/`. (CI also builds it; download the
`gp-native-aar` artifact from the Actions run.)

## 6. Tags

1. Stick one RFID (NFC) chip, NTAG215 or NTAG216, on each dummy tool.
2. Read each chip's UID with any NFC reader app (for example NXP TagInfo).
3. Replace the `TODO-NFC-*` values in `firebase/seed/dummy-data.json` and re-run the seed,
   or edit the tool in the Firebase console.
4. Measure each tool's position in metres from the marker and update `locations`.

## 7. Before you push

Run the checks in [CONTRIBUTING.md](../../CONTRIBUTING.md#running-the-checks-locally).
