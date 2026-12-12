using System;
using System.Linq;
using System.Reflection;
using UnityEditor;
using UnityEngine;
using UnityEngine.TextCore.LowLevel;
using UnityEngine.TextCore.Text;
using UnityEngine.UIElements;

namespace GP.Editor
{
    /// <summary>
    /// Makes Arabic readable in the app's UI Toolkit screens, in one go:
    /// a dynamic font asset from Fonts/NotoSansArabicUI-Regular.ttf (a fallback font: Latin text keeps the
    /// theme's font), a panel text settings asset with that font first in its fallback list, the
    /// panel settings pointing at it and at the ICU data, and UI Toolkit's "Enable Advanced Text
    /// Generator" on (ProjectSettings/UIToolkitProjectSettings.asset, which the repo already has).
    /// The shaping itself (joined letters, right-to-left order) is the Advanced Text Generator's,
    /// switched on for every element in Theme.uss (-unity-text-generator: advanced).
    /// Why the UI variant of Noto Sans Arabic: the Advanced Text Generator takes a line's height from
    /// the font file itself (FreeType and HarfBuzz read it; "customization of glyph metrics is not
    /// available"), and plain Noto Sans Arabic has very tall vertical metrics (2.1 em a line, against
    /// about 1.2 em for the Latin font), so every Arabic line was nearly twice as tall. Noto Sans Arabic
    /// UI is the same design made for UI with tighter metrics (1.36 em a line).
    /// Safe to run again: it updates what is there. A font asset made from another file (the old
    /// "NotoSansArabic SDF") is replaced, and dropped from the fallback list.
    /// Run it from GP > Set Up Arabic Font, or in batch mode:
    /// Unity -batchmode -quit -projectPath unity/GPMaintenanceAR -executeMethod GP.Editor.ArabicFontSetup.Run
    /// </summary>
    public static class ArabicFontSetup
    {
        private const string FontPath = "Assets/_Project/Fonts/NotoSansArabicUI-Regular.ttf";
        private const string FontAssetName = "NotoSansArabicUI SDF";
        private const string FontAssetPath = "Assets/_Project/Fonts/" + FontAssetName + ".asset";
        // What earlier runs of this script made from plain Noto Sans Arabic (too tall a line).
        private const string OldFontAssetPath = "Assets/_Project/Fonts/NotoSansArabic SDF.asset";
        private const string TextSettingsPath = "Assets/_Project/UI/PanelTextSettings.asset";
        private const string PanelSettingsPath = "Assets/_Project/UI/PanelSettings.asset";

        // Where Unity keeps ICU's data for the Advanced Text Generator (built-in extra resources).
        private const string IcuDataName = "icudt73l.bytes";

        // Same as Unity's own "Font Asset > SDF" menu: 90 pt samples, 9 px padding, 1024 atlas.
        private const int SamplingPointSize = 90;
        private const int AtlasPadding = 9;
        private const int AtlasSize = 1024;

        // An Arabic line may be at most this much taller than a Latin one: Arabic needs a little more
        // room (marks above and below the letters), but not a double-spaced look.
        private const float MaxLineHeightVsLatin = 1.35f;
        // Used when the Latin font's own numbers can't be read: per point of font size.
        private const float LatinLineHeightPerPoint = 1.2f;

        [MenuItem("GP/Set Up Arabic Font")]
        public static void Run()
        {
            try
            {
                var fontAsset = FontAssetFromTtf();
                var textSettings = TextSettingsWithFallback(fontAsset);
                KeepLineHeightNearLatin(fontAsset, PrimaryFontAsset(textSettings));
                DeleteOldFontAsset();
                PointPanelSettings(textSettings);
                EnableAdvancedText();
                AssetDatabase.SaveAssets();
                AssetDatabase.Refresh();
                Debug.Log("GP: Arabic font set up: " + FontAssetPath + " is first in the fallback fonts of " +
                          TextSettingsPath + ", which " + PanelSettingsPath + " uses.");
            }
            catch (Exception e)
            {
                Debug.LogError("GP: Arabic font setup failed: " + e);
                if (Application.isBatchMode) EditorApplication.Exit(1);
            }
        }

        private static FontAsset FontAssetFromTtf()
        {
            var font = AssetDatabase.LoadAssetAtPath<Font>(FontPath);
            if (font == null) throw new InvalidOperationException(FontPath + " is missing or didn't import as a font (Git LFS: run `git lfs pull`, " +
                                                                  "or download it as Fonts/README.txt says).");

            // Already made from this font file: keep it (the fallback list and the metrics check
            // below still run). Made from another file: make it again.
            var existing = AssetDatabase.LoadAssetAtPath<FontAsset>(FontAssetPath);
            if (existing != null)
            {
                var source = new SerializedObject(existing).FindProperty("m_SourceFontFileGUID");
                if (source == null || source.stringValue == AssetDatabase.AssetPathToGUID(FontPath)) return existing;
                AssetDatabase.DeleteAsset(FontAssetPath);
            }

            // Dynamic: glyphs go into the atlas as text needs them, so the asset stays small and any
            // Arabic letter works. The Advanced Text Generator only works with dynamic font assets.
            var fontAsset = FontAsset.CreateFontAsset(font, SamplingPointSize, AtlasPadding, GlyphRenderMode.SDFAA,
                AtlasSize, AtlasSize, AtlasPopulationMode.Dynamic, true);
            if (fontAsset == null) throw new InvalidOperationException("Unity couldn't make a font asset from " + FontPath + ".");
            fontAsset.name = FontAssetName;

            AssetDatabase.CreateAsset(fontAsset, FontAssetPath);
            // The atlas and material live inside the font asset, as Unity's own menu does it.
            var textures = fontAsset.atlasTextures ?? Array.Empty<Texture2D>();
            for (var i = 0; i < textures.Length; i++)
            {
                if (textures[i] == null || AssetDatabase.Contains(textures[i])) continue;
                textures[i].name = fontAsset.name + " Atlas" + (i == 0 ? string.Empty : " " + i);
                AssetDatabase.AddObjectToAsset(textures[i], fontAsset);
            }
            if (fontAsset.material != null && !AssetDatabase.Contains(fontAsset.material))
            {
                fontAsset.material.name = fontAsset.name + " Material";
                AssetDatabase.AddObjectToAsset(fontAsset.material, fontAsset);
            }

            // What Unity's menu also records: the font file's GUID, and an empty atlas in builds
            // (it fills on the phone). These fields are internal, so set them by name when present.
            var so = new SerializedObject(fontAsset);
            SetString(so, "m_SourceFontFileGUID", AssetDatabase.AssetPathToGUID(FontPath));
            SetObject(so, "m_SourceFontFile_EditorRef", font);
            SetObject(so, "m_SourceFontFile", font);
            SetBool(so, "m_ClearDynamicDataOnBuild", true);
            so.ApplyModifiedPropertiesWithoutUndo();

            EditorUtility.SetDirty(fontAsset);
            AssetDatabase.SaveAssets();
            AssetDatabase.ImportAsset(FontAssetPath);
            return AssetDatabase.LoadAssetAtPath<FontAsset>(FontAssetPath) ?? fontAsset;
        }

        private static PanelTextSettings TextSettingsWithFallback(FontAsset fontAsset)
        {
            var settings = AssetDatabase.LoadAssetAtPath<PanelTextSettings>(TextSettingsPath);
            if (settings == null)
            {
                // A copy of the settings the panel uses today (no text settings set), so nothing else
                // changes: same default font, sprites and fallbacks, plus Arabic.
                var panel = AssetDatabase.LoadAssetAtPath<PanelSettings>(PanelSettingsPath);
                var current = panel != null && panel.textSettings != null ? panel.textSettings : DefaultPanelTextSettings();
                settings = current != null ? UnityEngine.Object.Instantiate(current) : ScriptableObject.CreateInstance<PanelTextSettings>();
                settings.name = "PanelTextSettings";
                settings.hideFlags = HideFlags.None;
                AssetDatabase.CreateAsset(settings, TextSettingsPath);
            }

            var old = AssetDatabase.LoadAssetAtPath<FontAsset>(OldFontAssetPath);
            var fallbacks = settings.fallbackFontAssets?.Where(f => f != null && f != fontAsset && f != old).ToList()
                            ?? new System.Collections.Generic.List<FontAsset>();
            // First: the theme's own font still draws every letter it has (all the Latin text);
            // only letters it lacks come from here, and Arabic should come from Noto.
            fallbacks.Insert(0, fontAsset);
            settings.fallbackFontAssets = fallbacks;
            EditorUtility.SetDirty(settings);
            return settings;
        }

        // The font Latin text is drawn in: the text settings' default font, when it has one.
        private static FontAsset PrimaryFontAsset(PanelTextSettings settings)
        {
            var p = new SerializedObject(settings).FindProperty("m_DefaultFontAsset");
            return p?.objectReferenceValue as FontAsset;
        }

        // Caps the Arabic font's line height (and its ascent and descent, in the same proportion) at
        // MaxLineHeightVsLatin times the Latin font's, at the same point size. With Noto Sans Arabic UI
        // this changes nothing (about 1.36 em against 1.2 em: 1.13 times); it only steps in for a
        // taller font. Note: the Advanced Text Generator reads line metrics from the font file, not
        // from these numbers (Unity: "customization of glyph metrics is not available"), so the real
        // fix is the font file; this keeps the asset's own numbers in line for anything that reads them.
        private static void KeepLineHeightNearLatin(FontAsset arabic, FontAsset latin)
        {
            var face = arabic.faceInfo;
            if (face.pointSize <= 0 || face.lineHeight <= 0) return;

            var latinPerPoint = LatinLineHeightPerPoint;
            var latinName = "a usual Latin font (" + LatinLineHeightPerPoint + " em)";
            if (latin != null && latin != arabic && latin.faceInfo.pointSize > 0 && latin.faceInfo.lineHeight > 0)
            {
                latinPerPoint = latin.faceInfo.lineHeight / latin.faceInfo.pointSize;
                latinName = latin.name;
            }

            var arabicPerPoint = face.lineHeight / face.pointSize;
            var ratio = arabicPerPoint / latinPerPoint;
            Debug.Log("GP: Arabic line height " + arabicPerPoint.ToString("0.000") + " em, " + ratio.ToString("0.00") +
                      " times " + latinName + " (" + latinPerPoint.ToString("0.000") + " em); at most " + MaxLineHeightVsLatin + " wanted.");
            if (ratio <= MaxLineHeightVsLatin + 0.005f) return;

            var target = latinPerPoint * MaxLineHeightVsLatin * face.pointSize;
            var span = face.ascentLine - face.descentLine;
            var scale = span > 0 ? target / span : target / face.lineHeight;

            var so = new SerializedObject(arabic);
            var info = so.FindProperty("m_FaceInfo");
            var line = info?.FindPropertyRelative("m_LineHeight");
            var ascent = info?.FindPropertyRelative("m_AscentLine");
            var descent = info?.FindPropertyRelative("m_DescentLine");
            if (line != null && ascent != null && descent != null)
            {
                line.floatValue = target;
                ascent.floatValue = face.ascentLine * scale;
                descent.floatValue = face.descentLine * scale;
                so.ApplyModifiedPropertiesWithoutUndo();
            }
            else
            {
                face.lineHeight = target;
                face.ascentLine *= scale;
                face.descentLine *= scale;
                var property = typeof(FontAsset).GetProperty("faceInfo", BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);
                if (property == null || !property.CanWrite)
                {
                    Debug.LogWarning("GP: couldn't change " + FontAssetName + "'s line metrics in this Unity version; use a font with tighter metrics.");
                    return;
                }
                property.SetValue(arabic, face);
            }
            EditorUtility.SetDirty(arabic);
            Debug.Log("GP: capped " + FontAssetName + "'s line height at " + MaxLineHeightVsLatin + " times the Latin font's.");
        }

        // The asset earlier runs made from plain Noto Sans Arabic: out of the fallback list by now, so
        // nothing uses it. (Its .ttf, Fonts/NotoSansArabic.ttf, can be deleted by hand.)
        private static void DeleteOldFontAsset()
        {
            if (AssetDatabase.LoadAssetAtPath<FontAsset>(OldFontAssetPath) == null) return;
            AssetDatabase.SaveAssets();
            AssetDatabase.DeleteAsset(OldFontAssetPath);
            Debug.Log("GP: deleted " + OldFontAssetPath + " (replaced by " + FontAssetPath + ").");
        }

        private static PanelTextSettings DefaultPanelTextSettings()
        {
            try
            {
                var property = typeof(PanelTextSettings).GetProperty("defaultPanelTextSettings",
                    BindingFlags.Static | BindingFlags.NonPublic | BindingFlags.Public);
                return property?.GetValue(null) as PanelTextSettings;
            }
            catch (Exception)
            {
                return null;
            }
        }

        private static void PointPanelSettings(PanelTextSettings textSettings)
        {
            var panel = AssetDatabase.LoadAssetAtPath<PanelSettings>(PanelSettingsPath);
            if (panel == null) throw new InvalidOperationException(PanelSettingsPath + " is missing.");
            panel.textSettings = textSettings;

            // The Advanced Text Generator reads ICU's data from the panel settings. Unity usually fills
            // this in itself once Advanced Text is on; set it here too so a batch build has it.
            var so = new SerializedObject(panel);
            var icu = so.FindProperty("m_ICUDataAsset");
            if (icu != null && icu.objectReferenceValue == null)
            {
                UnityEngine.TextAsset data = null;
                try
                {
                    data = AssetDatabase.GetBuiltinExtraResource<UnityEngine.TextAsset>(IcuDataName);
                }
                catch (Exception)
                {
                    // Not there in this Unity version: Unity adds ICU to the build by itself.
                }
                if (data != null)
                {
                    icu.objectReferenceValue = data;
                    so.ApplyModifiedPropertiesWithoutUndo();
                }
                else
                {
                    Debug.LogWarning("GP: no built-in " + IcuDataName + " found; Unity should add ICU's data to the build " +
                                     "by itself while Advanced Text is on. If Arabic is still unjoined on the phone, " +
                                     "turn Edit > Project Settings > UI Toolkit > Enable Advanced Text Generator off and on.");
                }
            }
            EditorUtility.SetDirty(panel);
        }

        // Edit > Project Settings > UI Toolkit > "Enable Advanced Text Generator". The settings class is
        // internal to the Editor, so it is found by name; ProjectSettings/UIToolkitProjectSettings.asset
        // in the repo already has it on, so this only repairs a project where it was turned off.
        private static void EnableAdvancedText()
        {
            var type = AppDomain.CurrentDomain.GetAssemblies()
                .Select(a => a.GetType("UnityEditor.UIElements.UIToolkitProjectSettings", false))
                .FirstOrDefault(t => t != null);
            var instance = FindStatic(type, "instance") as UnityEngine.Object;
            if (instance == null)
            {
                Debug.LogWarning("GP: couldn't read the UI Toolkit project settings. Check that Edit > Project Settings > " +
                                 "UI Toolkit > Enable Advanced Text Generator is ticked.");
                return;
            }
            var so = new SerializedObject(instance);
            var enabled = so.FindProperty("m_EnableAdvancedText");
            if (enabled == null || enabled.boolValue) return;
            enabled.boolValue = true;
            so.ApplyModifiedPropertiesWithoutUndo();
            var save = type.GetMethod("Save", BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public,
                null, new[] { typeof(bool) }, null)
                ?? type.BaseType?.GetMethod("Save", BindingFlags.Instance | BindingFlags.NonPublic, null, new[] { typeof(bool) }, null);
            save?.Invoke(instance, new object[] { true });
            Debug.Log("GP: turned on UI Toolkit's Advanced Text Generator.");
        }

        private static object FindStatic(Type type, string name)
        {
            for (var t = type; t != null; t = t.BaseType)
            {
                var property = t.GetProperty(name, BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic);
                if (property != null) return property.GetValue(null);
            }
            return null;
        }

        private static void SetString(SerializedObject so, string name, string value)
        {
            var p = so.FindProperty(name);
            if (p != null && p.propertyType == SerializedPropertyType.String) p.stringValue = value;
        }

        private static void SetObject(SerializedObject so, string name, UnityEngine.Object value)
        {
            var p = so.FindProperty(name);
            if (p != null && p.propertyType == SerializedPropertyType.ObjectReference && p.objectReferenceValue == null) p.objectReferenceValue = value;
        }

        private static void SetBool(SerializedObject so, string name, bool value)
        {
            var p = so.FindProperty(name);
            if (p != null && p.propertyType == SerializedPropertyType.Boolean) p.boolValue = value;
        }
    }
}
