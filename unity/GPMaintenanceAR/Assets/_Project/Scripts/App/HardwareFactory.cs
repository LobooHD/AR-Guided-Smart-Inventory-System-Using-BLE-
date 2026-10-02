using GP.Core.Services;
using GP.Infrastructure.Android;
using GP.Infrastructure.Demo;
using UnityEngine;

namespace GP.App
{
    internal static class HardwareFactory
    {
        public static ITagReader CreateTagReader() =>
            Application.platform == RuntimePlatform.Android ? new AndroidNfcTagReader() : (ITagReader)new NullTagReader();
    }
}
