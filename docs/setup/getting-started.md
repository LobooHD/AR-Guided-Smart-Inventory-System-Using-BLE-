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
password `Admin1234567`. `former@gp.test` is a switched-off account for trying the lockout
messages. This password only exists in the emulator; the seed script refuses to use it against
a real project.

Running the seed again resets the demo data (no duplicates). `npm run seed:reset` also wipes
everything people did in the emulator since, for a clean start. If the emulators aren't
running, the seed says so and stops.

`npm test` (the rules tests) starts its own emulator on other ports (`firebase.test.json`), so
it works while `npm run emulators` is open.

## 3. Dashboard

```bash
cd dashboard
cp .env.example .env.local   # keep VITE_USE_EMULATORS=true for local work
npm ci
npm run dev                  # http://127.0.0.1:5173
```

Sign in with an admin or technician account. "Keep me signed in" is for your own computer;
without it the session ends when the tab closes or after 30 idle minutes.

To try a production build against the emulators, use `npm run build` then `npm run preview`
(http://127.0.0.1:4173). A build made with `VITE_USE_EMULATORS=true` only runs on localhost; for a
real deployment set the four `VITE_FIREBASE_*` values and `VITE_USE_EMULATORS=false`.

## 4. Unity app

1. Unity Hub > Add > `unity/GPMaintenanceAR`. Open with 6000.3 LTS.
2. Let packages import (AR Foundation and ARCore 6.6.2).
3. **Edit > Project Settings > XR Plug-in Management > Android**: tick **Google ARCore**.
4. **Player > Android**: Minimum API 24, Scripting Backend IL2CPP, Target ARM64.
5. Menu **GP > Build Main Scene**. This creates `Scenes/Main.unity`.
6. The marker is in the project: `Assets/_Project/AR/MarkerLibrary.asset` holds
   `gp-storage-marker.png` at 180 mm, and Build Main Scene assigns it to the **AR Tracked Image
   Manager**. Print `docs/setup/gp-storage-marker-A4.pdf` at 100% (the square must measure
   180 mm) and lay it flat where the room's plan says: the front-left corner, top edge pointing
   into the room. A marker printed at another size is set in the library's Physical Size.
7. Press Play. Without Firebase the Editor uses demo data. The email picks the account: `admin@x`,
   `tech@x`, `employee2@x` (Employee Two, who has the pipe wrench), or anything else for
   Employee One. Any password of 6+ characters works.
8. To try the AR arrow without a phone, open **Tracking** and pick a tool. In the Editor (with
   no AR running) the app acts as if the marker was seen and draws a simple room: walk with
   **W/S**, step with **A/D**, turn with the arrow keys, hold the right mouse button to look
   around, **Shift** to go faster, **R** to start again. This test mode is never in phone builds.

### Adding Firebase to Unity

1. Create a Firebase project, add an Android app with your package name.
2. Download `google-services.json` into `unity/GPMaintenanceAR/Assets/` (it is git-ignored).
3. Download the four Firebase Unity SDK tarballs that `Packages/manifest.json` points at into
   `unity/GPMaintenanceAR/ThirdParty/` (git-ignored, about 78 MB), from
   `https://dl.google.com/games/registry/unity/<package>/<package>-<version>.tgz`:
   `com.google.firebase.app`, `com.google.firebase.auth` and `com.google.firebase.firestore`
   13.17.0, and `com.google.external-dependency-manager` 1.2.186. Unity picks them up on open.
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

## 6. Beacons

1. Set up one Bluetooth beacon per dummy tool, following [ble-beacons.md](ble-beacons.md)
   ("Run in RAM" only, never Burn). Each gets the project UUID, major `1` and its own minor.
2. Check that `beaconId` for each tool in `firebase/seed/dummy-data.json` matches the beacon you
   stuck on it, and re-run the seed (or edit the tool and its `beacons/{id}` link in the console).
3. Measure each tool's position in metres from the marker and update `locations`.

## 7. Before you push

Run the checks in [CONTRIBUTING.md](../../CONTRIBUTING.md#running-the-checks-locally).
