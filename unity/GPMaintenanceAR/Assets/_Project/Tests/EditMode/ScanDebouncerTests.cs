using System;
using GP.Core.Services;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class ScanDebouncerTests
    {
        private static readonly DateTime T0 = new DateTime(2026, 10, 2, 9, 0, 0, DateTimeKind.Utc);

        [Test]
        public void HandlesTheFirstScan()
        {
            Assert.IsTrue(new ScanDebouncer().ShouldHandle("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", T0));
        }

        [Test]
        public void IgnoresTheSameBeaconStraightAgain()
        {
            var debouncer = new ScanDebouncer();
            debouncer.ShouldHandle("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", T0);
            Assert.IsFalse(debouncer.ShouldHandle("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", T0.AddMilliseconds(300)));
        }

        [Test]
        public void KeepsIgnoringABeaconThePhoneIsHeldAgainst()
        {
            var debouncer = new ScanDebouncer(TimeSpan.FromSeconds(2));
            debouncer.ShouldHandle("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", T0);
            for (var s = 1; s <= 10; s++) Assert.IsFalse(debouncer.ShouldHandle("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", T0.AddSeconds(s)));
        }

        [Test]
        public void HandlesTheSameBeaconAfterAPause()
        {
            var debouncer = new ScanDebouncer(TimeSpan.FromSeconds(2));
            debouncer.ShouldHandle("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", T0);
            Assert.IsTrue(debouncer.ShouldHandle("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", T0.AddSeconds(3)));
        }

        [Test]
        public void HandlesADifferentBeaconAtOnce()
        {
            var debouncer = new ScanDebouncer();
            debouncer.ShouldHandle("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", T0);
            Assert.IsTrue(debouncer.ShouldHandle("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:2", T0.AddMilliseconds(100)));
        }

        [Test]
        public void NeverSwallowsAScanWhenTheClockJumpsBack()
        {
            var debouncer = new ScanDebouncer();
            debouncer.ShouldHandle("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", T0);
            Assert.IsTrue(debouncer.ShouldHandle("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", T0.AddMinutes(-5)));
        }

        [Test]
        public void IgnoresEmptyIds()
        {
            Assert.IsFalse(new ScanDebouncer().ShouldHandle(null, T0));
            Assert.IsFalse(new ScanDebouncer().ShouldHandle("", T0));
        }
    }
}
