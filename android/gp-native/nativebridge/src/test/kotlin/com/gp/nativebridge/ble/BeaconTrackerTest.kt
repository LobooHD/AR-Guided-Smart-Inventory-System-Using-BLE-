package com.gp.nativebridge.ble

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BeaconTrackerTest {
    private val wrench = "C8:47:8C:00:00:01"
    private val drill = "C8:47:8C:00:00:02"

    @Test
    fun ignoresDevicesThatAreNotWatched() {
        val t = BeaconTracker()
        t.watch(listOf(wrench))
        assertNull(t.onSighting("AA:BB:CC:DD:EE:FF", -50, 0))
    }

    @Test
    fun reportsWatchedBeaconsWhateverTheAddressSpelling() {
        val t = BeaconTracker()
        t.watch(listOf("c8478c000001"))
        val reading = t.onSighting("c8:47:8c:00:00:01", -60, 0)
        assertEquals(BeaconReading(wrench, -60, Proximity.CLOSE), reading)
    }

    @Test
    fun dropsInvalidAddressesFromTheWatchList() {
        val t = BeaconTracker()
        t.watch(listOf(wrench, "not-an-address", ""))
        assertEquals(setOf(wrench), t.watched())
    }

    @Test
    fun rewatchingForgetsOldBeaconsButKeepsHistoryOfOnesStillWatched() {
        val t = BeaconTracker()
        t.watch(listOf(wrench, drill))
        t.onSighting(wrench, -90, 0)
        t.watch(listOf(wrench))
        assertNull(t.onSighting(drill, -60, 100))
        // Smoothing continued from -90 rather than starting fresh at -60.
        assertTrue(t.onSighting(wrench, -60, 100)!!.smoothedRssi < -80)
    }

    @Test
    fun reportsALostBeaconOnceUntilItIsSeenAgain() {
        val t = BeaconTracker(lostAfterMs = 5_000)
        t.watch(listOf(wrench, drill))
        t.onSighting(wrench, -70, 0)
        t.onSighting(drill, -70, 4_000)

        assertEquals(emptyList<String>(), t.takeLost(5_000))
        assertEquals(listOf(wrench), t.takeLost(6_000))
        assertEquals(emptyList<String>(), t.takeLost(7_000))

        t.onSighting(wrench, -70, 8_000)
        assertEquals(listOf(drill), t.takeLost(9_500))
    }

    @Test
    fun neverReportsABeaconThatWasNeverSeenAsLost() {
        val t = BeaconTracker()
        t.watch(listOf(wrench))
        assertEquals(emptyList<String>(), t.takeLost(60_000))
    }
}
