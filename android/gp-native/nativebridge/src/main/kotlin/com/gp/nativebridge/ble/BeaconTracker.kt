package com.gp.nativebridge.ble

/** What the app learns about one beacon after a reading. */
data class BeaconReading(val address: String, val smoothedRssi: Int, val proximity: Proximity)

/**
 * Keeps per-beacon state for the beacons the app cares about. Pure logic with no Android
 * types, so it is unit-tested on the JVM; [BleBeaconScanner] feeds it from the radio.
 *
 * Only watched addresses are tracked. Every other Bluetooth device nearby is ignored, so the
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

    private val states = HashMap<String, State>()

    /** Replaces the watch list. Beacons no longer watched are forgotten. */
    @Synchronized
    fun watch(addresses: Collection<String>) {
        val wanted = addresses.mapNotNull(BeaconAddress::normalize).toSet()
        states.keys.retainAll(wanted)
        for (address in wanted) {
            states.getOrPut(address) { State(smootherFactory()) }
        }
    }

    @Synchronized
    fun watched(): Set<String> = states.keys.toSet()

    /** Returns the updated reading, or null if the address isn't watched. */
    @Synchronized
    fun onSighting(rawAddress: String, rssi: Int, atMs: Long): BeaconReading? {
        val address = BeaconAddress.normalize(rawAddress) ?: return null
        val state = states[address] ?: return null
        val smoothed = state.smoother.add(rssi, atMs)
        val proximity = classifier.classify(smoothed, state.proximity)
        state.proximity = proximity
        state.lastSeenMs = atMs
        return BeaconReading(address, Math.round(smoothed).toInt(), proximity)
    }

    /** Returns beacons not heard for longer than lostAfterMs, each reported once until seen again. */
    @Synchronized
    fun takeLost(nowMs: Long): List<String> {
        val lost = states.filter { (_, s) -> s.proximity != null && nowMs - s.lastSeenMs > lostAfterMs }
        for (state in lost.values) state.proximity = null
        return lost.keys.sorted()
    }
}
