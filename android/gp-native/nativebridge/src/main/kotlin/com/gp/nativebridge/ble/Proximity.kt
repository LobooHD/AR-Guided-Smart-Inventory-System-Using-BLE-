package com.gp.nativebridge.ble

/**
 * How near a beacon is, in the coarse steps that signal strength can honestly give indoors.
 * We deliberately don't turn this into metres: ±1 to 3 m is the best a phone can do, so the AR
 * distance stays the number shown to the user and this only says "warmer" or "colder".
 *
 * [IMMEDIATE] means the phone is held right next to the beacon. It replaces the old RFID chip
 * tap: it opens the tool's page, and while tracking it means "you've reached the equipment".
 */
enum class Proximity { FAR, NEAR, CLOSE, IMMEDIATE }

/**
 * Turns a smoothed RSSI into a [Proximity] step, with a dead band at each boundary so the
 * result doesn't flicker when the user stands right on a line.
 *
 * The defaults are a starting point for a coin-cell beacon at the settings in
 * docs/setup/ble-beacons.md (beacon #1 read -37 dBm at 10 cm and -59 dBm at 1 m). Each room should
 * be measured and the numbers set from that.
 */
class ProximityClassifier(
    private val immediateAtDbm: Double = -48.0,
    private val closeAtDbm: Double = -65.0,
    private val nearAtDbm: Double = -80.0,
    private val hysteresisDb: Double = 4.0,
) {
    init {
        require(immediateAtDbm > closeAtDbm && closeAtDbm > nearAtDbm) {
            "each line must be stronger (higher) than the next: immediate > close > near"
        }
        require(hysteresisDb >= 0) { "hysteresisDb can't be negative" }
    }

    /** Returns the step for [smoothedDbm], given what the step was last time. */
    fun classify(smoothedDbm: Double, previous: Proximity?): Proximity {
        val plain = stepFor(smoothedDbm, 0.0)
        if (previous == null || plain == previous) return plain
        // Moving to a nearer step needs the signal to clear the line by the margin, and moving
        // away needs it to fall below the line by the margin. Otherwise we stay where we were.
        return if (plain.ordinal > previous.ordinal) {
            maxOf(previous, stepFor(smoothedDbm, -hysteresisDb))
        } else {
            minOf(previous, stepFor(smoothedDbm, hysteresisDb))
        }
    }

    // A positive shift makes each step easier to reach, a negative one harder.
    private fun stepFor(dbm: Double, shiftDb: Double): Proximity = when {
        dbm + shiftDb >= immediateAtDbm -> Proximity.IMMEDIATE
        dbm + shiftDb >= closeAtDbm -> Proximity.CLOSE
        dbm + shiftDb >= nearAtDbm -> Proximity.NEAR
        else -> Proximity.FAR
    }
}
