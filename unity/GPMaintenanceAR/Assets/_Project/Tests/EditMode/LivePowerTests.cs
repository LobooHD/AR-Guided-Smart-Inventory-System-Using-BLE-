using GP.Core.Domain;
using NUnit.Framework;

namespace GP.Core.Tests
{
    public class LivePowerPolicyTests
    {
        private const float NoHeadroom = float.NaN;

        [Test]
        public void ACoolPhoneKeepsTheUsualCadence()
        {
            Assert.AreEqual(LiveCadence.ActiveGap, LivePowerPolicy.Gap(LiveCheckState.HoldStill, 0f, LivePowerPolicy.ThermalNone, 0.4f));
            Assert.AreEqual(LiveCadence.IdleGap, LivePowerPolicy.Gap(LiveCheckState.NoTool, 5f, LivePowerPolicy.ThermalNone, 0.4f));
            Assert.AreEqual(LiveCadence.SentGap, LivePowerPolicy.Gap(LiveCheckState.Sent, 0f, LivePowerPolicy.ThermalNone, 0.4f));
        }

        [Test]
        public void APhoneThatSaysNothingAboutItsHeatIsTreatedAsCool()
        {
            Assert.AreEqual(LiveCadence.ActiveGap, LivePowerPolicy.Gap(LiveCheckState.HoldStill, 0f, LivePowerPolicy.ThermalUnknown, NoHeadroom));
            Assert.AreEqual(LiveCadence.ActiveGap, LivePowerPolicy.Gap(LiveCheckState.HoldStill, 0f, LivePowerPolicy.ThermalUnknown, -1f));
            Assert.AreEqual(0f, LivePowerPolicy.HeatGap(LivePowerPolicy.ThermalUnknown, NoHeadroom));
        }

        [Test]
        public void TheDetectorSlowsStepByStepAsThePhoneHeatsUp()
        {
            float At(int status) => LivePowerPolicy.Gap(LiveCheckState.HoldStill, 0f, status, NoHeadroom);
            Assert.AreEqual(LivePowerPolicy.WarmGap, At(LivePowerPolicy.ThermalLight));
            Assert.AreEqual(LivePowerPolicy.HotGap, At(LivePowerPolicy.ThermalModerate));
            Assert.AreEqual(LivePowerPolicy.SevereGap, At(LivePowerPolicy.ThermalSevere));
            Assert.AreEqual(LivePowerPolicy.SevereGap, At(LivePowerPolicy.ThermalCritical));
            Assert.Less(At(LivePowerPolicy.ThermalNone), At(LivePowerPolicy.ThermalLight));
        }

        [Test]
        public void HeadroomSlowsTheDetectorBeforeTheStatusChanges()
        {
            float At(float headroom) => LivePowerPolicy.Gap(LiveCheckState.HoldStill, 0f, LivePowerPolicy.ThermalNone, headroom);
            Assert.AreEqual(LiveCadence.ActiveGap, At(0.84f));
            Assert.AreEqual(LivePowerPolicy.WarmGap, At(0.85f));
            Assert.AreEqual(LivePowerPolicy.HotGap, At(1.0f));
            Assert.AreEqual(LivePowerPolicy.HotGap, At(1.3f));
        }

        [Test]
        public void HeatNeverSpeedsUpAnIdleDetector()
        {
            // Idle is already 4 a second; a warm phone's 10 a second limit must not raise it.
            Assert.AreEqual(LiveCadence.IdleGap, LivePowerPolicy.Gap(LiveCheckState.NoTool, 5f, LivePowerPolicy.ThermalLight, NoHeadroom));
            Assert.AreEqual(LivePowerPolicy.SevereGap, LivePowerPolicy.Gap(LiveCheckState.NoTool, 5f, LivePowerPolicy.ThermalSevere, NoHeadroom));
        }

        [Test]
        public void ALongEmptyViewDropsToTwoASecondAndComesBackWithTheTool()
        {
            Assert.AreEqual(LiveCadence.IdleGap, LivePowerPolicy.Gap(LiveCheckState.NoTool, 19.9f, LivePowerPolicy.ThermalNone, NoHeadroom));
            Assert.AreEqual(LivePowerPolicy.DeepIdleGap, LivePowerPolicy.Gap(LiveCheckState.NoTool, 20f, LivePowerPolicy.ThermalNone, NoHeadroom));
            // The moment a tool shows, the screen sets the time since a tool to 0: full speed again.
            Assert.AreEqual(LiveCadence.ActiveGap, LivePowerPolicy.Gap(LiveCheckState.MoveBack, 0f, LivePowerPolicy.ThermalNone, NoHeadroom));
        }
    }

    public class LiveIdleTests
    {
        [Test]
        public void NothingBeforeTheViewStarts()
        {
            Assert.IsFalse(new LiveIdle().ShouldPause(1000f));
        }

        [Test]
        public void AnEmptyViewPausesAfterAMinuteAndAHalf()
        {
            var idle = new LiveIdle();
            idle.Touch(10f);
            for (var t = 10f; t < 99f; t += 0.5f)
            {
                idle.Update(LiveCheckState.NoTool, t);
                Assert.IsFalse(idle.ShouldPause(t), $"at {t}");
            }
            Assert.IsTrue(idle.ShouldPause(100f));
        }

        [Test]
        public void AChangeOrATouchStartsTheWaitAgain()
        {
            var idle = new LiveIdle();
            idle.Update(LiveCheckState.NoTool, 0f);
            idle.Update(LiveCheckState.MoveBack, 80f);
            Assert.IsFalse(idle.ShouldPause(120f));
            Assert.IsTrue(idle.ShouldPause(170f));
            idle.Touch(169f);
            Assert.IsFalse(idle.ShouldPause(170f));
        }

        [Test]
        public void AToolLeftInViewAfterItsCheckPausesToo()
        {
            var idle = new LiveIdle();
            idle.Update(LiveCheckState.Sent, 0f);
            idle.Update(LiveCheckState.Sent, 89f);
            Assert.IsFalse(idle.ShouldPause(89f));
            Assert.IsTrue(idle.ShouldPause(90f));
        }

        [Test]
        public void NeverWhileACheckIsAboutToBeSent()
        {
            var idle = new LiveIdle();
            idle.Update(LiveCheckState.HoldStill, 0f);
            Assert.IsFalse(idle.ShouldPause(500f));
            idle.Update(LiveCheckState.Ready, 501f);
            Assert.IsFalse(idle.ShouldPause(1000f));
        }

        [Test]
        public void ResetForgetsAndZeroSwitchesItOff()
        {
            var idle = new LiveIdle();
            idle.Update(LiveCheckState.NoTool, 0f);
            idle.Reset();
            Assert.IsFalse(idle.ShouldPause(500f));
            var off = new LiveIdle { PauseAfter = 0 };
            off.Update(LiveCheckState.NoTool, 0f);
            Assert.IsFalse(off.ShouldPause(500f));
        }
    }

    public class WarmUpPacerTests
    {
        private const float Frame = 1f / 30f;

        [Test]
        public void GrowsWhileFramesStayOnTime()
        {
            var pacer = new WarmUpPacer();
            var last = 0;
            for (var i = 0; i < 20; i++)
            {
                var n = pacer.Next(Frame, Frame);
                Assert.GreaterOrEqual(n, last);
                last = n;
            }
            Assert.AreEqual(pacer.MaxLayers, last);
        }

        [Test]
        public void HalvesAfterALateFrameAndNeverStops()
        {
            var pacer = new WarmUpPacer();
            for (var i = 0; i < 20; i++) pacer.Next(Frame, Frame);
            Assert.AreEqual(12, pacer.Next(0.2f, Frame));
            Assert.AreEqual(6, pacer.Next(0.2f, Frame));
            for (var i = 0; i < 10; i++) Assert.GreaterOrEqual(pacer.Next(0.2f, Frame), 1);
            Assert.AreEqual(1, pacer.Layers);
        }

        [Test]
        public void AFrameALittleOverIsNotLate()
        {
            var pacer = new WarmUpPacer();
            var before = pacer.Layers;
            Assert.Greater(pacer.Next(Frame * 1.4f, Frame), before);
        }

        [Test]
        public void SomeoneWaitingGetsAtLeastEightLayersAFrame()
        {
            var pacer = new WarmUpPacer();
            for (var i = 0; i < 10; i++) Assert.GreaterOrEqual(pacer.Next(0.3f, Frame, urgent: true), 8);
            for (var i = 0; i < 30; i++) pacer.Next(Frame, Frame, urgent: true);
            Assert.AreEqual(64, pacer.Layers);
            // Back to the quiet pace once nobody waits.
            Assert.LessOrEqual(pacer.Next(Frame, Frame), pacer.MaxLayers);
        }

        [Test]
        public void AnUnknownFrameTimeIsNotLate()
        {
            var pacer = new WarmUpPacer();
            Assert.AreEqual(5, pacer.Next(0f, 0f));
        }
    }

    public class FrameStatsTests
    {
        [Test]
        public void SummarisesAndCountsStutters()
        {
            var stats = new FrameStats();
            for (var i = 0; i < 98; i++) stats.Add(0.033f);
            stats.Add(0.060f);
            stats.Add(0.120f);
            Assert.AreEqual(", frames p50 33 p95 33 max 120 ms, 2 slow", stats.Summary());
            // Starts again.
            Assert.AreEqual(0, stats.Count);
            Assert.AreEqual(string.Empty, stats.Summary());
        }

        [Test]
        public void IgnoresFramesWithoutATime()
        {
            var stats = new FrameStats();
            stats.Add(0f);
            stats.Add(-1f);
            Assert.AreEqual(0, stats.Count);
        }
    }

    public class LivePerfDueTests
    {
        [Test]
        public void DueOnlyWhenAReportWouldCome()
        {
            var perf = new LivePerf();
            Assert.IsFalse(perf.Due(100f, 5f));
            perf.Add(20, 5, 0f);
            Assert.IsFalse(perf.Due(4.9f, 5f));
            Assert.IsTrue(perf.Due(5f, 5f));
            Assert.IsNotNull(perf.Report(5f, 5f));
            Assert.IsFalse(perf.Due(11f, 5f));
        }
    }
}
