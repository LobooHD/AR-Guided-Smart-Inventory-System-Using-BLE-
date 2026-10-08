package com.gp.nativebridge.ble

import org.junit.Assert.assertEquals
import org.junit.Test

class ProximityClassifierTest {
    private val c = ProximityClassifier(immediateAtDbm = -48.0, closeAtDbm = -65.0, nearAtDbm = -80.0, hysteresisDb = 4.0)

    @Test
    fun withNoHistoryUsesThePlainLines() {
        assertEquals(Proximity.IMMEDIATE, c.classify(-37.0, null))
        assertEquals(Proximity.IMMEDIATE, c.classify(-48.0, null))
        assertEquals(Proximity.CLOSE, c.classify(-60.0, null))
        assertEquals(Proximity.CLOSE, c.classify(-65.0, null))
        assertEquals(Proximity.NEAR, c.classify(-70.0, null))
        assertEquals(Proximity.FAR, c.classify(-81.0, null))
    }

    @Test
    fun justCrossingALineIsNotEnoughToMoveCloser() {
        assertEquals(Proximity.NEAR, c.classify(-64.0, Proximity.NEAR))
        assertEquals(Proximity.CLOSE, c.classify(-61.0, Proximity.NEAR))
        assertEquals(Proximity.CLOSE, c.classify(-47.0, Proximity.CLOSE))
        assertEquals(Proximity.IMMEDIATE, c.classify(-44.0, Proximity.CLOSE))
    }

    @Test
    fun justCrossingALineIsNotEnoughToMoveAway() {
        assertEquals(Proximity.IMMEDIATE, c.classify(-50.0, Proximity.IMMEDIATE))
        assertEquals(Proximity.CLOSE, c.classify(-53.0, Proximity.IMMEDIATE))
        assertEquals(Proximity.CLOSE, c.classify(-67.0, Proximity.CLOSE))
        assertEquals(Proximity.NEAR, c.classify(-70.0, Proximity.CLOSE))
        assertEquals(Proximity.NEAR, c.classify(-83.0, Proximity.NEAR))
        assertEquals(Proximity.FAR, c.classify(-85.0, Proximity.NEAR))
    }

    @Test
    fun aBigJumpSkipsSteps() {
        assertEquals(Proximity.IMMEDIATE, c.classify(-40.0, Proximity.FAR))
        assertEquals(Proximity.FAR, c.classify(-95.0, Proximity.IMMEDIATE))
    }

    @Test
    fun aJumpThatOnlyClearsTheFirstLineStopsThere() {
        // -66 clears "near" by more than the margin but is not past "close" at all.
        assertEquals(Proximity.NEAR, c.classify(-66.0, Proximity.FAR))
        // -46 clears "close" by more than the margin but is only 2 dB past "immediate".
        assertEquals(Proximity.CLOSE, c.classify(-46.0, Proximity.NEAR))
    }

    @Test(expected = IllegalArgumentException::class)
    fun refusesLinesInTheWrongOrder() {
        ProximityClassifier(closeAtDbm = -80.0, nearAtDbm = -65.0)
    }

    @Test(expected = IllegalArgumentException::class)
    fun refusesAnImmediateLineWeakerThanClose() {
        ProximityClassifier(immediateAtDbm = -70.0, closeAtDbm = -65.0)
    }
}
