Noto Sans Arabic UI (NotoSansArabicUI-Regular.ttf)
Copyright 2022 The Noto Project Authors (https://github.com/notofonts/arabic)
Licensed under the SIL Open Font License 1.1: see OFL.txt in this folder.
Taken from github.com/notofonts/notofonts.github.io, fonts/NotoSansArabicUI/unhinted/ttf/
NotoSansArabicUI-Regular.ttf (version 2.011, static regular; SHA-256
f4fe1866a64cba1e8b8d08a67cd29070f919edf778ca5de983c1f2a690fc953b).

Why the UI variant: the Advanced Text Generator takes the height of a line from the font file, and plain
Noto Sans Arabic is very tall (2.11 em a line: ascender 1374, descender -738, per 1000), so Arabic lines
came out nearly twice the height of Latin ones (about 1.2 em). The UI variant is the same design with UI
metrics (1.36 em a line: ascender 1069, descender -293).

Used only as a fallback font for Arabic text in the app's UI (UI/PanelTextSettings.asset). To make
or refresh the font asset and the fallback list, run GP > Set Up Arabic Font in the
Editor, or in batch mode:
  Unity -batchmode -quit -projectPath unity/GPMaintenanceAR -executeMethod GP.Editor.ArabicFontSetup.Run
It replaces the older "NotoSansArabic SDF" asset; the old NotoSansArabic.ttf can then be deleted.

*.ttf goes through Git LFS. If NotoSansArabicUI-Regular.ttf is missing (or is a small LFS pointer
file), download it into this folder under that name:
  https://raw.githubusercontent.com/notofonts/notofonts.github.io/main/fonts/NotoSansArabicUI/unhinted/ttf/NotoSansArabicUI-Regular.ttf
Commit it (with Git LFS) from a machine that can push LFS objects.
