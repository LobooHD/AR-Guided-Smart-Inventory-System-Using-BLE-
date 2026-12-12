using UnityEngine;

namespace GP.UI.Components
{
    /// <summary>
    /// Takes one still from the camera as an upright JPEG small enough for the database
    /// (<see cref="GP.Core.Domain.MaintenanceCheck.MaxPhotoBytes"/>). Shrinking happens on the GPU
    /// (one Blit); only the small picture is turned and encoded on the CPU.
    /// </summary>
    public static class PhotoCapture
    {
        public const int MaxSide = 1600;
        private static readonly int[] Qualities = { 85, 75, 65, 55, 45 };

        /// <summary>The upright still, to show and to send. Null when the camera has no picture yet.</summary>
        public static Texture2D Still(WebCamTexture camera)
        {
            if (camera == null || camera.width < 32 || camera.height < 32) return null;
            var scale = Mathf.Min(1f, (float)MaxSide / Mathf.Max(camera.width, camera.height));
            var width = Mathf.Max(1, Mathf.RoundToInt(camera.width * scale));
            var height = Mathf.Max(1, Mathf.RoundToInt(camera.height * scale));

            var target = RenderTexture.GetTemporary(width, height, 0);
            var before = RenderTexture.active;
            Graphics.Blit(camera, target);
            RenderTexture.active = target;
            var still = new Texture2D(width, height, TextureFormat.RGB24, false);
            still.ReadPixels(new Rect(0, 0, width, height), 0, 0);
            still.Apply();
            RenderTexture.active = before;
            RenderTexture.ReleaseTemporary(target);

            return Upright(still, camera.videoRotationAngle, camera.videoVerticallyMirrored);
        }

        /// <summary>JPEG bytes within the limit, lowering the quality as needed. Null if it never fits.</summary>
        public static byte[] Jpeg(Texture2D still, int maxBytes)
        {
            foreach (var quality in Qualities)
            {
                var bytes = still.EncodeToJPG(quality);
                if (bytes.Length <= maxBytes) return bytes;
            }
            return null;
        }

        // The camera delivers its picture turned by videoRotationAngle (clockwise) and sometimes flipped.
        // Pixels are stored bottom row first, so y counts upwards.
        private static Texture2D Upright(Texture2D source, int angle, bool mirrored)
        {
            angle = ((angle % 360) + 360) % 360;
            if (angle == 0 && !mirrored) return source;
            int w = source.width, h = source.height;
            var pixels = source.GetPixels32();
            var turned = angle == 90 || angle == 270;
            int nw = turned ? h : w, nh = turned ? w : h;
            var output = new Color32[pixels.Length];
            for (var y = 0; y < h; y++)
            {
                var sy = mirrored ? h - 1 - y : y;
                for (var x = 0; x < w; x++)
                {
                    int nx, ny;
                    switch (angle)
                    {
                        case 90: nx = y; ny = w - 1 - x; break;
                        case 180: nx = w - 1 - x; ny = h - 1 - y; break;
                        case 270: nx = h - 1 - y; ny = x; break;
                        default: nx = x; ny = y; break;
                    }
                    output[ny * nw + nx] = pixels[sy * w + x];
                }
            }
            var result = new Texture2D(nw, nh, TextureFormat.RGB24, false);
            result.SetPixels32(output);
            result.Apply();
            Object.Destroy(source);
            return result;
        }
    }
}
