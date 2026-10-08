package com.gp.nativebridge.ble

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BeaconTrackerTest {
    private val uuid = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C"
    private val wrench = IBeaconId(uuid, 1, 1)
    private val drill = IBeaconId(uuid, 1, 2)

    @Test
    fun ignoresBeaconsThatAreNotWatched() {
        val t = BeaconTracker()
        t.watch(listOf("$uuid:1:1"))
        assertNull(t.onSighting(IBeaconId(uuid, 1, 9), -50, 0))
        assertNull(t.onSighting(IBeaconId("00000000-0000-0000-0000-000000000000", 1, 1), -50, 0))
    }

    @Test
    fun reportsWatchedBeaconsWhateverTheUuidSpelling() {
        val t = BeaconTracker()
        t.watch(listOf("9dd3c4678a714f619cceb5f011aca86c:1:1"))
        assertEquals(BeaconReading(wrench, -60, Proximity.CLOSE), t.onSighting(wrench, -60, 0))
    }

    @Test
    fun dropsInvalidIdsFromTheWatchList() {
        val t = BeaconTracker()
        t.watch(listOf("$uuid:1:1", "not-an-id", ""))
        assertEquals(setOf(wrench), t.watched())
    }

    @Test
    fun rewatchingForgetsOldBeaconsButKeepsHistoryOfOnesStillWatched() {
        val t = BeaconTracker()
        t.watch(listOf("$wrench", "$drill"))
        t.onSighting(wrench, -90, 0)
        t.watch(listOf("$wrench"))
        assertNull(t.onSighting(drill, -60, 100))
        // Smoothing continued from -90 rather than starting fresh at -60.
        assertTrue(t.onSighting(wrench, -60, 100)!!.smoothedRssi < -80)
    }

    @Test
    fun reportsALostBeaconOnceUntilItIsSeenAgain() {
        val t = BeaconTracker(lostAfterMs = 5_000)
        t.watch(listOf("$wrench", "$drill"))
        t.onSighting(wrench, -70, 0)
        t.onSighting(drill, -70, 4_000)

        assertEquals(emptyList<IBeaconId>(), t.takeLost(5_000))
        assertEquals(listOf(wrench), t.takeLost(6_000))
        assertEquals(emptyList<IBeaconId>(), t.takeLost(7_000))

        t.onSighting(wrench, -70, 8_000)
        assertEquals(listOf(drill), t.takeLost(9_500))
    }

    @Test
    fun neverReportsABeaconThatWasNeverSeenAsLost() {
        val t = BeaconTracker()
        t.watch(listOf("$wrench"))
        assertEquals(emptyList<IBeaconId>(), t.takeLost(60_000))
    }
}
