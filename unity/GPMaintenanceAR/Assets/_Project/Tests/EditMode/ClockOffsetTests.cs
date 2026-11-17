using GP.Core.Ar;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class ClockOffsetTests
    {
        // The laptop's clock reads this many ms when the phone's reads zero seconds.
        private const double LaptopAheadMs = 1_760_000_000_000;

        private static void Send(ClockOffset clock, double sentAtPhoneSeconds, double tripSeconds, string run = "a") =>
            clock.Add(sentAtPhoneSeconds + tripSeconds, LaptopAheadMs + sentAtPhoneSeconds * 1000, run);

        [Test]
        public void OneDocumentIsNotEnough()
        {
            var clock = new ClockOffset();
            Assert.IsFalse(clock.HasValue);
            Send(clock, 10, 0.4);
            Assert.IsFalse(clock.HasValue, "one alone may be an old document arriving late");
            Send(clock, 12, 0.4);
            Assert.IsTrue(clock.HasValue);
        }

        [Test]
        public void TheFastestTripWins()
        {
            var clock = new ClockOffset();
            Send(clock, 10, 0.9);
            Send(clock, 12, 0.3);
            Send(clock, 14, 0.7);
            Send(clock, 16, 0.5);
            // A laptop time comes out on the phone's clock, late by the fastest trip and a little creep.
            Assert.AreEqual(20 + 0.3, clock.ToPhoneSeconds(LaptopAheadMs + 20_000), 0.01);
        }

        [Test]
        public void LaptopTimesKeepTheirPrecision()
        {
            // The offset is a number near 1.76e9 seconds; a float would lose minutes of it.
            var clock = new ClockOffset();
            Send(clock, 100.25, 0.0);
            Send(clock, 102.25, 0.0);
            Assert.AreEqual(101.125, clock.ToPhoneSeconds(LaptopAheadMs + 101_125), 1e-6);
        }

        [Test]
        public void ATripThatGotSlowerIsFollowedSlowly()
        {
            var clock = new ClockOffset();
            Send(clock, 0, 0.2);
            Send(clock, 2, 0.2);
            var before = clock.Seconds;
            // From now on every trip takes 0.5 s (Wi-Fi to mobile data).
            for (var t = 4.0; t <= 604; t += 2) Send(clock, t, 0.5);
            Assert.Greater(clock.Seconds, before + 0.25, "ten minutes of creep have followed it up");
            Assert.LessOrEqual(clock.Seconds, before + 0.3 + 1e-9, "but never past the trips seen");
        }

        [Test]
        public void OneLateDocumentChangesNothing()
        {
            var clock = new ClockOffset();
            Send(clock, 0, 0.3);
            Send(clock, 2, 0.3);
            var version = clock.Version;
            Send(clock, 4, 1.8);
            Send(clock, 6, 0.3);
            Assert.AreEqual(version, clock.Version);
            Assert.AreEqual(10.3, clock.ToPhoneSeconds(LaptopAheadMs + 10_000), 0.01);
        }

        [Test]
        public void TheLaptopsClockGoingBackIsNoticedAfterAFewDocuments()
        {
            var clock = new ClockOffset();
            Send(clock, 0, 0.3);
            Send(clock, 2, 0.3);
            var version = clock.Version;
            // The laptop's clock went back 20 s: its documents now look 20 s late.
            const double back = 20;
            for (var t = 4.0; t <= 8; t += 2) clock.Add(t + 0.3, LaptopAheadMs + (t - back) * 1000, "a");
            Assert.AreEqual(version + 1, clock.Version);
            Assert.AreEqual(30.3, clock.ToPhoneSeconds(LaptopAheadMs + (30 - back) * 1000), 0.01);
        }

        [Test]
        public void TheLaptopsClockLeapingAheadIsNoticedAtOnce()
        {
            var clock = new ClockOffset();
            Send(clock, 0, 0.3);
            Send(clock, 2, 0.3);
            var version = clock.Version;
            clock.Add(4.3, LaptopAheadMs + (4 + 50) * 1000, "a");
            Assert.AreEqual(version + 1, clock.Version);
            Assert.IsFalse(clock.HasValue, "it starts again, and one document is not enough");
        }

        [Test]
        public void OnASteadyClockSlowDocumentsStartNothingAgain()
        {
            // A few seconds of bad Wi-Fi: three documents in a row arrive late. A steady clock can't
            // have stepped, so nothing is thrown away and the offset stays where it was.
            var clock = new ClockOffset();
            for (var t = 0; t < 30; t++) clock.Add(t + 0.3, LaptopAheadMs + t * 1000.0, "a", steady: true);
            var version = clock.Version;
            var offset = clock.Seconds;
            // Sent at 30, 31 and 32 s, all delivered after 34 s; then the one sent at 34 s, on time.
            for (var t = 30; t < 33; t++) clock.Add(34 + (t - 30) * 0.1, LaptopAheadMs + t * 1000.0, "a", steady: true);
            clock.Add(34 + 0.3, LaptopAheadMs + 34 * 1000.0, "a", steady: true);
            Assert.AreEqual(version, clock.Version);
            Assert.IsTrue(clock.HasValue);
            Assert.AreEqual(offset, clock.Seconds, 0.01);
        }

        [Test]
        public void OnASteadyClockAFasterTripIsTakenWithoutStartingAgain()
        {
            var clock = new ClockOffset();
            clock.Add(10 + 3.0, LaptopAheadMs + 10_000, "a", steady: true);
            clock.Add(12 + 2.5, LaptopAheadMs + 12_000, "a", steady: true);
            var version = clock.Version;
            clock.Add(15 + 0.3, LaptopAheadMs + 15_000, "a", steady: true);
            Assert.AreEqual(version, clock.Version);
            Assert.AreEqual(0.3 - LaptopAheadMs / 1000, clock.Seconds, 1e-6);
        }

        [Test]
        public void AnotherRunOfTheServiceStartsAgain()
        {
            var clock = new ClockOffset();
            Send(clock, 0, 0.3);
            Send(clock, 2, 0.3);
            var version = clock.Version;
            clock.Add(4.3, 1_000, "b");
            Assert.AreEqual(version + 1, clock.Version);
            Assert.IsFalse(clock.HasValue);
            clock.Add(6.3, 3_000, "b");
            Assert.IsTrue(clock.HasValue);
            Assert.AreEqual(8.3, clock.ToPhoneSeconds(5_000), 0.01);
        }

        [Test]
        public void NonsenseIsIgnored()
        {
            var clock = new ClockOffset();
            clock.Add(double.NaN, 1000, "a");
            clock.Add(1, double.PositiveInfinity, "a");
            Assert.IsFalse(clock.HasValue);
            Assert.AreEqual(0, clock.Version);
        }
    }
}
