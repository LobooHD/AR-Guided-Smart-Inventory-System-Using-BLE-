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
    fun oneSpikeIsIgnored() {
        val s = RssiSmoother()
        s.add(-80, 0)
        s.add(-80, 100)
        // A single 30 dB jump is outvoted by the readings around it.
        assertEquals(-80.0, s.add(-50, 200), 0.001)
        assertTrue(s.add(-80, 300) <= -80.0 + 0.001)
    }

    @Test
    fun aJumpThatLastsIsFollowed() {
        val s = RssiSmoother()
        s.add(-80, 0)
        s.add(-60, 1_000)
        assertTrue(s.add(-60, 2_000) > -75)
    }

    @Test
    fun followsARealChangeInAboutTwoSecondsHoweverOftenTheBeaconBroadcasts() {
        for (intervalMs in listOf(100L, 1_000L)) {
            val s = RssiSmoother()
            s.add(-85, 0)
            var t = 0L
            var last = 0.0
            while (t < 2_500) {
                t += intervalMs
                last = s.add(-60, t)
            }
            assertTrue("interval $intervalMs: expected near -60, got $last", last > -64)
        }
    }

    @Test
    fun aReadingSoonAfterTheLastCountsLessThanOneAfterAPause() {
        fun primed() = RssiSmoother().apply { add(-80, 0); add(-70, 100); add(-70, 200) }
        val quick = primed().add(-70, 300)
        val slow = primed().add(-70, 1_200)
        assertTrue(slow > quick)
    }

    @Test
    fun startsOverAfterALongSilence() {
        val s = RssiSmoother(restartAfterMs = 4_000)
        s.add(-90, 0)
        assertEquals(-60.0, s.add(-60, 10_000), 0.001)
    }
}
