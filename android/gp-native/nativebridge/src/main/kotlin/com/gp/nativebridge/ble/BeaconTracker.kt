package com.gp.nativebridge.ble

/** What the app learns about one beacon after a reading. */
data class BeaconReading(val beacon: IBeaconId, val smoothedRssi: Int, val proximity: Proximity)

/**
 * Keeps per-beacon state for every beacon with the project's UUID. Pure logic with no Android
 * types, so it is unit-tested on the JVM; [BleBeaconScanner] feeds it from the radio.
 *
 * Only beacons with the project UUID are tracked. Every other Bluetooth device nearby is
 * ignored, so the app never builds up a list of people's phones or headphones. Beacons not heard
 * for a minute are forgotten, and at most [maxBeacons] are kept, so memory stays small.
 */
class BeaconTracker(
    private val classifier: ProximityClassifier = ProximityClassifier(),
    private val lostAfterMs: Long = 5_000,
    private val forgetAfterMs: Long = 60_000,
    private val maxBeacons: Int = 64,
    private val smootherFactory: () -> RssiSmoother = { RssiSmoother() },
) {
    private class State(val smoother: RssiSmoother) {
        var proximity: Proximity? = null
        var lastSeenMs: Long = 0
    }

    private val states = HashMap<IBeaconId, State>()
    private var uuid: String? = null

    /** Tracks beacons with this UUID (any spelling), forgetting everything tracked before. Returns false if it isn't a UUID. */
    @Synchronized
    fun listenFor(projectUuid: String): Boolean {
        val normalized = IBeaconId.parse("$projectUuid:0:0")?.uuid ?: return false
        if (normalized != uuid) states.clear()
        uuid = normalized
        return true
    }

    @Synchronized
    fun projectUuid(): String? = uuid

    /** Returns the updated reading, or null if the beacon isn't one of ours. */
    @Synchronized
    fun onSighting(beacon: IBeaconId, rssi: Int, atMs: Long): BeaconReading? {
        if (beacon.uuid != uuid) return null
        // Android reports 127 for a frame with no RSSI, and nothing at or above 0 dBm is a real
        // reading. Taken as one, a single such frame counted as "held against the tool".
        if (rssi !in MIN_RSSI..MAX_RSSI) return null
        val state = states[beacon] ?: if (states.size < maxBeacons) State(smootherFactory()).also { states[beacon] = it } else return null
        val smoothed = state.smoother.add(rssi, atMs)
        val proximity = classifier.classify(smoothed, state.proximity)
        state.proximity = proximity
        state.lastSeenMs = atMs
        return BeaconReading(beacon, Math.round(smoothed).toInt(), proximity)
    }

    /**
     * Every beacon heard so far, now lost at once (Bluetooth went off, so none will be heard), each
     * reported once until seen again. Waiting for [takeLost] would leave them "near" for seconds.
     */
    @Synchronized
    fun takeAll(): List<IBeaconId> {
        val heard = states.filter { (_, s) -> s.proximity != null }
        for (state in heard.values) state.proximity = null
        return heard.keys.sortedBy { it.toString() }
    }

    /**
     * Returns beacons not heard for longer than lostAfterMs, each reported once until seen again,
     * and forgets beacons gone for longer than forgetAfterMs.
     */
    @Synchronized
    fun takeLost(nowMs: Long): List<IBeaconId> {
        states.entries.removeAll { (_, s) -> s.proximity == null && nowMs - s.lastSeenMs > forgetAfterMs }
        val lost = states.filter { (_, s) -> s.proximity != null && nowMs - s.lastSeenMs > lostAfterMs }
        for (state in lost.values) state.proximity = null
        return lost.keys.sortedBy { it.toString() }
    }

    private companion object {
        const val MIN_RSSI = -127
        const val MAX_RSSI = -1
    }
}
