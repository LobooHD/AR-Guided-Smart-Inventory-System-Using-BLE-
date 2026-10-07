package com.gp.nativebridge.ble

/**
 * How near a beacon is, in the coarse steps that signal strength can honestly give indoors.
 * We deliberately don't turn this into metres: ±1 to 3 m is the best a phone can do, so the AR
 * distance stays the number shown to the user and this only says "warmer" or "colder".
 */
enum class Proximity { FAR, NEAR, CLOSE }

/**
 * Turns a smoothed RSSI into a [Proximity] step, with a dead band at each boundary so the
 * result doesn't flicker when the user stands right on a line.
 *
 * The defaults are a starting point for a coin-cell beacon at its factory power. Each beacon
 * should be measured at about 1 m and 3 m in the real room and the numbers set from that.
 */
class ProximityClassifier(
    private val closeAtDbm: Double = -65.0,
    private val nearAtDbm: Double = -80.0,
    private val hysteresisDb: Double = 4.0,
) {
    init {
        require(closeAtDbm > nearAtDbm) { "closeAtDbm must be stronger (higher) than nearAtDbm" }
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
        dbm + shiftDb >= closeAtDbm -> Proximity.CLOSE
        dbm + shiftDb >= nearAtDbm -> Proximity.NEAR
        else -> Proximity.FAR
    }
}
