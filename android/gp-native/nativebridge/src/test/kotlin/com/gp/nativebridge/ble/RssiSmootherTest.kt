package com.gp.nativebridge.ble

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class RssiSmootherTest {
    @Test
    fun firstReadingIsTakenAsIs() {
        assertEquals(-70.0, RssiSmoother().add(-70, 0), 0.001)
    }

    @Test
    fun steadySignalStaysPut() {
        val s = RssiSmoother()
        repeat(20) { s.add(-70, it * 100L) }
        assertEquals(-70.0, s.add(-70, 2_000), 0.001)
    }

    @Test
    fun oneSpikeMovesTheValueOnlyALittle() {
        val s = RssiSmoother(alpha = 0.3, maxStepDb = 8.0)
        s.add(-80, 0)
        // A 30 dB jump is capped to 8 dB, then 30% of that is applied.
        assertEquals(-77.6, s.add(-50, 100), 0.001)
    }

    @Test
    fun aRealChangeIsFollowedWithinAFewSeconds() {
        val s = RssiSmoother()
        s.add(-85, 0)
        var last = 0.0
        for (i in 1..15) last = s.add(-60, i * 200L)
        assertTrue("expected close to -60, got $last", last > -62)
    }

    @Test
    fun startsOverAfterALongSilence() {
        val s = RssiSmoother(restartAfterMs = 4_000)
        s.add(-90, 0)
        assertEquals(-60.0, s.add(-60, 10_000), 0.001)
    }
}
