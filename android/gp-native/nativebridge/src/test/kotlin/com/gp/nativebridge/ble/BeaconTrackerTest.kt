package com.gp.nativebridge.ble

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BeaconTrackerTest {
    private val uuid = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C"
    private val wrench = IBeaconId(uuid, 1, 1)
    private val drill = IBeaconId(uuid, 1, 2)
    private val stranger = IBeaconId("00000000-0000-0000-0000-000000000000", 1, 1)

    private fun tracker(maxBeacons: Int = 64) = BeaconTracker(maxBeacons = maxBeacons).also { it.listenFor(uuid) }

    @Test
    fun reportsEveryBeaconWithTheProjectUuid() {
        val t = tracker()
        assertEquals(BeaconReading(wrench, -60, Proximity.CLOSE), t.onSighting(wrench, -60, 0))
        assertEquals(BeaconReading(drill, -90, Proximity.FAR), t.onSighting(drill, -90, 0))
    }

    @Test
    fun ignoresBeaconsFromAnyoneElse() {
        assertNull(tracker().onSighting(stranger, -40, 0))
    }

    @Test
    fun ignoresEverythingUntilToldWhichUuid() {
        assertNull(BeaconTracker().onSighting(wrench, -40, 0))
    }

    @Test
    fun acceptsTheUuidAsNanoBeaconConfigWantsIt() {
        val t = BeaconTracker()
        assertTrue(t.listenFor("9dd3c4678a714f619cceb5f011aca86c"))
        assertEquals(uuid, t.projectUuid())
        assertNotNull(t.onSighting(wrench, -60, 0))
    }

    @Test
    fun refusesSomethingThatIsNotAUuid() {
        val t = BeaconTracker()
        assertFalse(t.listenFor("not-a-uuid"))
        assertNull(t.projectUuid())
    }

    @Test
    fun keepsSmoothingPerBeacon() {
        val t = tracker()
        t.onSighting(wrench, -90, 0)
        t.onSighting(drill, -50, 0)
        // Smoothing continues from each beacon's own history, not the other's.
        assertTrue(t.onSighting(wrench, -60, 100)!!.smoothedRssi < -80)
        assertTrue(t.onSighting(drill, -50, 100)!!.smoothedRssi > -55)
    }

    @Test
    fun stopsAddingBeaconsAtTheLimit() {
        val t = tracker(maxBeacons = 1)
        assertNotNull(t.onSighting(wrench, -60, 0))
        assertNull(t.onSighting(drill, -60, 0))
        assertNotNull(t.onSighting(wrench, -60, 100))
    }

    @Test
    fun reportsALostBeaconOnceUntilItIsSeenAgain() {
        val t = tracker()
        t.onSighting(wrench, -70, 0)
        t.onSighting(drill, -70, 4_000)

        assertEquals(emptyList<IBeaconId>(), t.takeLost(5_000))
        assertEquals(listOf(wrench), t.takeLost(6_000))
        assertEquals(emptyList<IBeaconId>(), t.takeLost(7_000))

        t.onSighting(wrench, -70, 8_000)
        assertEquals(listOf(drill), t.takeLost(9_500))
    }

    @Test
    fun forgetsBeaconsGoneForAMinuteSoTheLimitFreesUp() {
        val t = tracker(maxBeacons = 1)
        t.onSighting(wrench, -60, 0)
        t.takeLost(10_000)
        t.takeLost(70_001)
        assertNotNull(t.onSighting(drill, -60, 70_002))
    }

    @Test
    fun switchingUuidForgetsTheOldBeacons() {
        val t = tracker()
        t.onSighting(wrench, -60, 0)
        t.listenFor(stranger.uuid)
        assertNull(t.onSighting(wrench, -60, 100))
        assertEquals(emptyList<IBeaconId>(), t.takeLost(60_000))
    }

    @Test
    fun ignoresFramesWithoutARealSignal() {
        // Android reports 127 when a frame has no RSSI. Taken as a reading, one such frame on a fresh
        // beacon counted as "held against the tool" and opened its page from across the room.
        val t = tracker()
        assertNull(t.onSighting(wrench, 127, 0))
        assertNull(t.onSighting(wrench, 0, 10))
        assertNull(t.onSighting(wrench, -128, 20))
        assertEquals(BeaconReading(wrench, -90, Proximity.FAR), t.onSighting(wrench, -90, 30))
    }

    @Test
    fun bluetoothGoingOffLosesEveryBeaconAtOnce() {
        val t = tracker()
        t.onSighting(wrench, -60, 0)
        t.onSighting(drill, -70, 0)
        assertEquals(listOf(wrench, drill), t.takeAll())
        // Each is reported once, and again only after it is heard again.
        assertEquals(emptyList<IBeaconId>(), t.takeAll())
        assertEquals(emptyList<IBeaconId>(), t.takeLost(10_000))
        t.onSighting(wrench, -60, 11_000)
        assertEquals(listOf(wrench), t.takeAll())
    }
}
