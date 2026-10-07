package com.gp.nativebridge.ble

import org.junit.Assert.assertEquals
import org.junit.Test

class ProximityClassifierTest {
    private val c = ProximityClassifier(closeAtDbm = -65.0, nearAtDbm = -80.0, hysteresisDb = 4.0)

    @Test
    fun withNoHistoryUsesThePlainLines() {
        assertEquals(Proximity.CLOSE, c.classify(-60.0, null))
        assertEquals(Proximity.CLOSE, c.classify(-65.0, null))
        assertEquals(Proximity.NEAR, c.classify(-70.0, null))
        assertEquals(Proximity.FAR, c.classify(-81.0, null))
    }

    @Test
    fun justCrossingALineIsNotEnoughToMoveCloser() {
        assertEquals(Proximity.NEAR, c.classify(-64.0, Proximity.NEAR))
        assertEquals(Proximity.CLOSE, c.classify(-61.0, Proximity.NEAR))
    }

    @Test
    fun justCrossingALineIsNotEnoughToMoveAway() {
        assertEquals(Proximity.CLOSE, c.classify(-67.0, Proximity.CLOSE))
        assertEquals(Proximity.NEAR, c.classify(-70.0, Proximity.CLOSE))
        assertEquals(Proximity.NEAR, c.classify(-83.0, Proximity.NEAR))
        assertEquals(Proximity.FAR, c.classify(-85.0, Proximity.NEAR))
    }

    @Test
    fun aBigJumpSkipsAStep() {
        assertEquals(Proximity.CLOSE, c.classify(-55.0, Proximity.FAR))
        assertEquals(Proximity.FAR, c.classify(-95.0, Proximity.CLOSE))
    }

    @Test
    fun aJumpThatOnlyClearsTheFirstLineStopsThere() {
        // -66 clears "near" by more than the margin but is not past "close" at all.
        assertEquals(Proximity.NEAR, c.classify(-66.0, Proximity.FAR))
    }

    @Test(expected = IllegalArgumentException::class)
    fun refusesLinesInTheWrongOrder() {
        ProximityClassifier(closeAtDbm = -80.0, nearAtDbm = -65.0)
    }
}
