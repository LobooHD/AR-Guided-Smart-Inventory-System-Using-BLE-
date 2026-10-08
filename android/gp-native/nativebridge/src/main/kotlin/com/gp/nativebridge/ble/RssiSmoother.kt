package com.gp.nativebridge.ble

import kotlin.math.abs
import kotlin.math.exp

/**
 * Smooths one beacon's signal strength.
 *
 * Indoors a single reading can jump 10 dB just because someone walked between the phone and
 * the shelf, so we never use raw readings. Each reading is first replaced by the middle of the
 * last three (one wild spike is simply outvoted), then averaged over time. If we haven't heard
 * the beacon for a while we start over instead of blending a fresh reading with an old one from
 * another part of the room.
 *
 * The average is by time, not by reading: it forgets at the same speed whether the beacon
 * broadcasts once a second or ten times a second. A per-reading average lagged about three
 * seconds behind a once-a-second beacon, enough to walk past a hallway before the signal caught up.
 */
class RssiSmoother(
    private val timeConstantMs: Double = 1_000.0,
    private val restartAfterMs: Long = 4_000,
) {
    init {
        require(timeConstantMs > 0) { "timeConstantMs must be positive" }
    }

    private val recent = ArrayDeque<Int>()
    private var value: Double? = null
    private var lastAtMs: Long = 0

    /** Feeds one reading and returns the smoothed value in dBm. */
    fun add(rssi: Int, atMs: Long): Double {
        val current = value
        val elapsedMs = atMs - lastAtMs
        lastAtMs = atMs

        if (current == null || elapsedMs > restartAfterMs) {
            recent.clear()
            recent.addLast(rssi)
            value = rssi.toDouble()
            return rssi.toDouble()
        }

        recent.addLast(rssi)
        if (recent.size > 3) recent.removeFirst()
        val steady = middle(current)

        // How much of the new reading to take: more the longer it has been since the last one.
        val weight = 1.0 - exp(-maxOf(0L, elapsedMs) / timeConstantMs)
        val smoothed = current + weight * (steady - current)
        value = smoothed
        return smoothed
    }

    // The middle of the last three readings. With only two, the one nearer the current value,
    // so a single jump right after a restart doesn't count either.
    private fun middle(current: Double): Double = when (recent.size) {
        3 -> recent.sorted()[1].toDouble()
        2 -> recent.minBy { abs(it - current) }.toDouble()
        else -> recent.first().toDouble()
    }
}
