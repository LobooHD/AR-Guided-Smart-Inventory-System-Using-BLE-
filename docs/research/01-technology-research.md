# Technology research

> **Snapshot of 2 October 2026.** The tag decision in sections 2, 3, 6 and 10 (RFID/NFC chips) was
> reversed on 8 October by [ADR 0005](../adr/0005-beacons-replace-rfid.md): every tool now carries a
> Bluetooth beacon and there are no chips. `NfcReaderBridge` and `ITagReader` no longer exist. The rest
> (AR, database, versions) still applies. Kept as the record of what was looked at before coding started.

Stage 1 of the project. This is what we looked into before writing any code, what we
picked, and why. Every pick here has a matching ADR in [`../adr`](../adr) if you want the
long version with the trade-off tables.

Research date: 2026-10-02. Versions move fast, so re-check the numbers below before you
lock a dependency.

---

## 1. What we are building (from the PD3 deck)

An Android app for oilfield technicians that:

1. Logs a user in (with "remember me").
2. Lists every piece of equipment in one tab, issued and available together.
3. Scans a tag on a tool and opens that tool's page.
4. Issues and returns tools, records who has each one and its condition.
5. Guides the user to a selected tool with AR arrows.
6. Shares the same data with an admin web dashboard.

The deck's ER model has five entities: **User, Item, Smart Tag, Location, Tracking Log**.
Our schema keeps those five and adds one (condition notes) for the technician messages.

---

## 2. "RFID" tags on a Samsung phone

**Finding:** Samsung Galaxy phones have an **NFC** reader (13.56 MHz, ISO 14443). NFC *is* a
type of RFID, but phones cannot read **UHF RFID** (860 to 960 MHz, the warehouse kind with
long range). So "scan the RFID tag with the phone" means an **NFC tag**, read by tapping the
phone within about 2 to 4 cm.

**Pick:** NXP **NTAG215** sticker tags (cheap, work on every Android NFC phone). The app reads
the tag's 7-byte UID and looks it up.

**Security note:** a plain UID can be copied onto another tag. That is fine for a prototype
in a simulated field, but it is not proof that the physical tool is present. The upgrade
path is **NTAG 424 DNA**, which signs every read (SUN/SDM messages) so clones fail. The tag
reader sits behind an interface (`ITagReader`) so this swap does not touch the UI.

## 3. Tracking: why RFID chips only

> **Decision (2026-10-02):** Salem chose RFID chips only, no Bluetooth tags. See
> [ADR 0002](../adr/0002-rfid-chips-only.md).

The deck lists "SmartTags" and a "SmartTag SDK". What we found:

- Samsung does **not** publish an SDK that lets a third-party app read Galaxy SmartTag
  signals. SmartTags are built for SmartThings Find, and the community projects that make
  them work elsewhere (for example the open-source uTag app) do it by patching Samsung's own
  app and going through the Samsung account cloud, not by reading the tag directly
  ([SamMobile](https://www.sammobile.com/news/galaxy-smarttag-2-work-any-android-phone-utag-app/),
  [Samsung SmartThings Find codelab](https://developer.samsung.com/codelab/smartthings/find-device.html)).
- Offline-finding trackers like SmartTag rotate their Bluetooth address and IDs on purpose so
  strangers cannot follow them (see [AirCatch, arXiv 2602.07656](https://arxiv.org/pdf/2602.07656)),
  which stops our app from telling tools apart. *(Inferred from published tracker research.)*

A passive RFID chip has no battery, so it only answers a reader that is very close. A phone
reads it at 2 to 4 cm. Long-range UHF RFID needs an external Bluetooth reader (Zebra RFD40,
Chainway R6 and similar), which costs too much for this project, so it is out of scope.

**How tracking works with chips only:**

| Question | Answered by |
|---|---|
| Which direction is the tool? | AR: each tool has a stored position (Location) measured from a printed marker |
| Is it close? | AR distance under 3 m |
| Am I there? | AR distance under 1 m, or for certain, tapping the tool's chip |

## 4. AR framework

- **Unity 6 LTS** with **AR Foundation 6.x** and the **Google ARCore XR Plugin 6.x**. The latest
  stable releases at research time were 6.6.2 for both packages, minimum editor Unity 6000.0
  ([packages.unity.com: arcore](https://packages.unity.com/com.unity.xr.arcore),
  [arfoundation](https://packages.unity.com/com.unity.xr.arfoundation)).
- AR Foundation gives us plane detection, the camera pose, and **image tracking**. We use one
  printed image marker at the storage area entrance as the shared origin, so stored tool
  positions line up with the real room every session.
- Devices must be on Google's ARCore supported list. Most recent Samsung Galaxy A and S
  phones are.

## 5. Database: local vs Firebase

Short answer: **Firebase (Cloud Firestore + Firebase Auth)**, with Firestore's built-in offline
cache on the phone. Full write-up in [ADR 0001](../adr/0001-firebase-firestore-over-local-db.md).

| | Local DB only (SQLite on phone) | Firebase Firestore |
|---|---|---|
| Dashboard sees the same data | No, needs our own server and sync | Yes, out of the box |
| Works with no signal | Yes | Yes, offline cache, syncs later |
| Login and password storage | We would build it (risky) | Firebase Auth handles it |
| Access control | We would build it | Security Rules, tested in CI |
| Cost for 5 tools and a class demo | Free | Free (Spark plan) |

Firebase Unity SDK at research time: **13.17.0** (17 Sep 2026), min Unity 2021, Android minSdk 23
([release notes](https://firebase.google.com/support/release-notes/unity)).

We deliberately stay on the **free Spark plan**: no Cloud Functions. Issue and return are
Firestore transactions, and the Security Rules enforce the allowed state changes so a
modified client still cannot cheat. Cloud Functions are the upgrade path if the rules get
too complicated.

## 6. Unity + Android Studio split

Unity can call Android APIs from C#, but NFC reader mode needs lifecycle hooks and callbacks
that are cleaner in Kotlin. So:

- **Android Studio** builds a small Kotlin library (`gp-native.aar`) with the
  `NfcReaderBridge` (reader mode) that reads each chip's UID.
- **Unity** drops the AAR into `Assets/Plugins/Android` and talks to it through
  `AndroidJavaProxy` callbacks.

## 7. UI framework inside Unity

**Unity UI Toolkit** (UXML + USS) over the older uGUI Canvas, because USS has variables:
the theme lives in one file (`Theme.uss`) and every screen reuses it. AR
arrows are 3D objects in the scene, not UI, so they do not fight with UI Toolkit.
See [ADR 0003](../adr/0003-unity-ui-toolkit.md).

## 8. Dashboard

A small web app (Vite + TypeScript, no UI framework) using the Firebase JS SDK, sharing the
same theme tokens. Keeping it framework-free means fewer dependencies to patch, and it is
small enough that a framework would mostly be weight.

## 9. Design and engineering guidelines

Third-party npx skill packs for frontend and UI design were suggested. Nothing from outside
has been installed yet, since that would run outside code in the project. The work follows
these guidelines instead:

| Area | Where it shows up |
|---|---|
| Architecture decision records | ADR format in `docs/adr` |
| Design system | Token set in `docs/design/ui-style-guide.md` |
| System design | Component split and data flow in `docs/architecture` |
| Testing strategy | What is unit tested vs rules tested vs manual |
| Security review | `docs/security/threat-model.md` and the rules |

## 10. Open decisions for the team

1. ~~**Tag hardware**~~ Decided: RFID (NFC) chips only.
2. **Third-party skills:** which external skill packs, if any, to install.
3. **GitHub repo:** where to push this scaffold.
