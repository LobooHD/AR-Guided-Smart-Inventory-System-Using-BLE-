package com.gp.nativebridge.ble

/** What the app learns about one beacon after a reading. */
data class BeaconReading(val beacon: IBeaconId, val smoothedRssi: Int, val proximity: Proximity)

/**
 * Keeps per-beacon state for the beacons the app cares about. Pure logic with no Android
 * types, so it is unit-tested on the JVM; [BleBeaconScanner] feeds it from the radio.
 *
 * Only watched beacons are tracked. Every other Bluetooth device nearby is ignored, so the
 * app never builds up a list of people's phones or headphones.
 */
class BeaconTracker(
    private val classifier: ProximityClassifier = ProximityClassifier(),
    private val lostAfterMs: Long = 5_000,
    private val smootherFactory: () -> RssiSmoother = { RssiSmoother() },
) {
    private class State(val smoother: RssiSmoother) {
        var proximity: Proximity? = null
        var lastSeenMs: Long = 0
    }

    private val states = HashMap<IBeaconId, State>()

    /** Replaces the watch list, given as `UUID:major:minor` text. Invalid ids are dropped. */
    @Synchronized
    fun watch(ids: Collection<String>) {
        val wanted = ids.mapNotNull(IBeaconId::parse).toSet()
        states.keys.retainAll(wanted)
        for (id in wanted) {
            states.getOrPut(id) { State(smootherFactory()) }
        }
    }

    @Synchronized
    fun watched(): Set<IBeaconId> = states.keys.toSet()

    /** Returns the updated reading, or null if the beacon isn't watched. */
    @Synchronized
    fun onSighting(beacon: IBeaconId, rssi: Int, atMs: Long): BeaconReading? {
        val state = states[beacon] ?: return null
        val smoothed = state.smoother.add(rssi, atMs)
        val proximity = classifier.classify(smoothed, state.proximity)
        state.proximity = proximity
        state.lastSeenMs = atMs
        return BeaconReading(beacon, Math.round(smoothed).toInt(), proximity)
    }

    /** Returns beacons not heard for longer than lostAfterMs, each reported once until seen again. */
    @Synchronized
    fun takeLost(nowMs: Long): List<IBeaconId> {
        val lost = states.filter { (_, s) -> s.proximity != null && nowMs - s.lastSeenMs > lostAfterMs }
        for (state in lost.values) state.proximity = null
        return lost.keys.sortedBy { it.toString() }
    }
}
