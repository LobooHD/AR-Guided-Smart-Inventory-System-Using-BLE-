using System;
using System.Threading.Tasks;
using GP.Core.Domain;
using UnityEngine;
using UnityEngine.Experimental.Rendering;
using UnityEngine.Rendering;

namespace GP.UI.Components
{
    /// <summary>
    /// Draws the camera picture upright into a texture, on the GPU: turned by the camera's angle,
    /// scaled, and placed so the upright frame's centre lands at a given point. One draw call. The
    /// detector's square input and the live photo both use it, so if the boxes sit right on the
    /// preview, the photo is the right way up too.
    /// </summary>
    public static class UprightBlit
    {
        /// <param name="scale">Target pixels per camera pixel.</param>
        /// <param name="centerX">Where the frame's centre lands in the target, in pixels from its left.</param>
        /// <param name="centerY">The same, from its top.</param>
        public static void Draw(Texture camera, RenderTexture target, int angle, bool mirrored, float scale,
            float centerX, float centerY, Color background)
        {
            var before = RenderTexture.active;
            RenderTexture.active = target;
            GL.PushMatrix();
            GL.LoadPixelMatrix(0, target.width, target.height, 0);
            GL.Clear(false, true, background);
            GL.MultMatrix(Matrix4x4.TRS(new Vector3(centerX, centerY, 0), Quaternion.Euler(0, 0, angle), new Vector3(1, mirrored ? -1 : 1, 1)));
            float w = camera.width * scale, h = camera.height * scale;
            Graphics.DrawTexture(new Rect(-w / 2, -h / 2, w, h), camera);
            GL.PopMatrix();
            RenderTexture.active = before;
        }
    }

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

        /// <summary>Set when the live photos come out upside down on a phone: some graphics APIs hand
        /// the rows back top first. Checked once per graphics API with one photo on the dashboard.</summary>
        public static bool FlipRows;

        /// <summary>
        /// The live view's photo, without stopping the picture: the crop is turned upright and shrunk
        /// on the GPU, comes back without blocking the frame (a frame or two later), and is made into
        /// a JPEG on a background thread. Null when the camera has no picture, the read failed, or the
        /// JPEG never fits maxBytes. Call from the main thread; the result arrives on the main thread.
        /// </summary>
        public static Task<byte[]> JpegAsync(WebCamTexture camera, FrameCrop crop, int maxBytes)
        {
            var done = new TaskCompletionSource<byte[]>(TaskCreationOptions.RunContinuationsAsynchronously);
            if (camera == null || camera.width < 32 || camera.height < 32)
            {
                done.SetResult(null);
                return done.Task;
            }
            int width = crop.OutWidth, height = crop.OutHeight;
            var angle = camera.videoRotationAngle;
            var (frameWidth, frameHeight) = ToolDetection.Upright(camera.width, camera.height, angle);
            var target = RenderTexture.GetTemporary(width, height, 0, RenderTextureFormat.ARGB32);
            UprightBlit.Draw(camera, target, angle, camera.videoVerticallyMirrored, crop.Scale,
                (frameWidth / 2f - crop.X) * crop.Scale, (frameHeight / 2f - crop.Y) * crop.Scale, Color.black);
            var flip = FlipRows;
            AsyncGPUReadback.Request(target, 0, TextureFormat.RGBA32, request =>
            {
                RenderTexture.ReleaseTemporary(target);
                if (request.hasError)
                {
                    done.TrySetResult(null);
                    return;
                }
                byte[] pixels;
                try
                {
                    // The native data lives only for this callback; the copy is a few MB and takes about a millisecond.
                    pixels = request.GetData<byte>().ToArray();
                }
                catch (Exception e)
                {
                    done.TrySetException(e);
                    return;
                }
                Task.Run(() =>
                {
                    try
                    {
                        if (flip) FlipRowsInPlace(pixels, width, height);
                        done.TrySetResult(EncodeWithin(pixels, width, height, maxBytes));
                    }
                    catch (Exception e)
                    {
                        done.TrySetException(e);
                    }
                });
            });
            return done.Task;
        }

        // Runs on a background thread: Unity documents ImageConversion.EncodeArrayToJPG as thread safe.
        private static byte[] EncodeWithin(byte[] rgba, int width, int height, int maxBytes)
        {
            foreach (var quality in Qualities)
            {
                var bytes = ImageConversion.EncodeArrayToJPG(rgba, GraphicsFormat.R8G8B8A8_UNorm, (uint)width, (uint)height, 0, quality);
                if (bytes != null && bytes.Length <= maxBytes) return bytes;
            }
            return null;
        }

        private static void FlipRowsInPlace(byte[] rgba, int width, int height)
        {
            var row = width * 4;
            var spare = new byte[row];
            for (int top = 0, bottom = height - 1; top < bottom; top++, bottom--)
            {
                Buffer.BlockCopy(rgba, top * row, spare, 0, row);
                Buffer.BlockCopy(rgba, bottom * row, rgba, top * row, row);
                Buffer.BlockCopy(spare, 0, rgba, bottom * row, row);
            }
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
            UnityEngine.Object.Destroy(source);
            return result;
        }
    }
}
