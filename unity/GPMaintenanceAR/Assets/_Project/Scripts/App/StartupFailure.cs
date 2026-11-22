using System;
using UnityEngine;
using UnityEngine.UIElements;

namespace GP.App
{
    /// <summary>
    /// What the person sees when the app can't start. No screen has loaded Theme.uss at that point,
    /// so the look is set here by hand with the theme's own colours and sizes; otherwise the message
    /// would be tiny unstyled text in a corner of a blank screen.
    /// </summary>
    internal static class StartupFailure
    {
        /// <param name="onRetry">Run by "Try again"; null where trying again can't help, and then there is no button.</param>
        public static void Show(VisualElement root, string message, Action onRetry)
        {
            root.style.flexGrow = 1;
            var block = new VisualElement();
            block.style.flexGrow = 1;
            block.style.justifyContent = Justify.Center;
            block.style.paddingLeft = 48;
            block.style.paddingRight = 48;
            block.style.paddingTop = 96;
            block.style.paddingBottom = 96;
            block.style.backgroundColor = Rgb(0x09, 0x09, 0x0A);

            var title = new Label("Shelfinder can't start right now");
            title.style.fontSize = 52;
            title.style.unityFontStyleAndWeight = FontStyle.Bold;
            title.style.color = Rgb(0xF4, 0xF4, 0xF5);
            title.style.whiteSpace = WhiteSpace.Normal;
            title.style.marginBottom = 24;
            block.Add(title);

            var text = new Label(message);
            text.style.fontSize = 36;
            text.style.color = Rgb(0xA3, 0xA5, 0xAA);
            text.style.whiteSpace = WhiteSpace.Normal;
            block.Add(text);

            if (onRetry != null)
            {
                var retry = new Button { text = "Try again" };
                retry.style.minHeight = 96;
                retry.style.marginTop = 48;
                retry.style.fontSize = 36;
                retry.style.unityFontStyleAndWeight = FontStyle.Bold;
                retry.style.color = Rgb(0x14, 0x16, 0x08);
                retry.style.backgroundColor = Rgb(0xD6, 0xF3, 0x6A);
                retry.clicked += () =>
                {
                    block.RemoveFromHierarchy();
                    onRetry();
                };
                block.Add(retry);
            }
            root.Add(block);
        }

        private static Color Rgb(byte r, byte g, byte b) => new Color32(r, g, b, 255);
    }
}
