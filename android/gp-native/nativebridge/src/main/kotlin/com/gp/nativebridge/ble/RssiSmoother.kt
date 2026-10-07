package com.gp.nativebridge.ble

/**
 * Smooths one beacon's signal strength.
 *
 * Indoors a single reading can jump 10 dB just because someone walked between the phone and
 * the shelf, so we never use raw readings. First we cap how far one reading may move away from
 * the current value (one wild spike can't swing the result), then we take an exponential
 * moving average. If we haven't heard the beacon for a while we start over instead of
 * blending a fresh reading with an old one from another part of the room.
 */
class RssiSmoother(
    private val alpha: Double = 0.3,
    private val maxStepDb: Double = 8.0,
    private val restartAfterMs: Long = 4_000,
) {
    init {
        require(alpha > 0 && alpha <= 1) { "alpha must be in (0, 1]" }
        require(maxStepDb > 0) { "maxStepDb must be positive" }
    }

    private var value: Double? = null
    private var lastAtMs: Long = 0

    /** Feeds one reading and returns the smoothed value in dBm. */
    fun add(rssi: Int, atMs: Long): Double {
        val current = value
        val smoothed = if (current == null || atMs - lastAtMs > restartAfterMs) {
            rssi.toDouble()
        } else {
            val capped = rssi.toDouble().coerceIn(current - maxStepDb, current + maxStepDb)
            current + alpha * (capped - current)
        }
        value = smoothed
        lastAtMs = atMs
        return smoothed
    }
}
