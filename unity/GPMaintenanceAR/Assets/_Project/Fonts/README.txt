Noto Sans Arabic (NotoSansArabic.ttf)
Copyright 2022 The Noto Project Authors (https://github.com/notofonts/arabic)
Licensed under the SIL Open Font License 1.1: see OFL.txt in this folder.
Taken from github.com/google/fonts, ofl/notosansarabic/NotoSansArabic[wdth,wght].ttf (variable
font, v2.012; renamed). Unity uses its default instance: regular weight, normal width.

Used only as a fallback font for Arabic text in the app's UI (UI/PanelTextSettings.asset). To make
or refresh the font asset and the fallback list, run GP > Set Up Arabic Font in the
Editor, or in batch mode:
  Unity -batchmode -quit -projectPath unity/GPMaintenanceAR -executeMethod GP.Editor.ArabicFontSetup.Run

NOT IN GIT YET: *.ttf goes through Git LFS and the cloud session that added this folder could not
reach the LFS server. Before running the setup, download the file into this folder as
NotoSansArabic.ttf:
  https://raw.githubusercontent.com/google/fonts/main/ofl/notosansarabic/NotoSansArabic%5Bwdth,wght%5D.ttf
Commit it (with Git LFS) from a machine that can push LFS objects.
