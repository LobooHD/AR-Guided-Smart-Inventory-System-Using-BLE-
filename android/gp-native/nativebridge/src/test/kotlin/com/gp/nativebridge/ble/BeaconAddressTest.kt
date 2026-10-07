package com.gp.nativebridge.ble

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BeaconAddressTest {
    @Test
    fun acceptsTheCommonSpellingsAndReturnsOneFormat() {
        assertEquals("C8:47:8C:00:12:AB", BeaconAddress.normalize("c8:47:8c:00:12:ab"))
        assertEquals("C8:47:8C:00:12:AB", BeaconAddress.normalize(" C8-47-8C-00-12-AB "))
        assertEquals("C8:47:8C:00:12:AB", BeaconAddress.normalize("C8478C0012AB"))
    }

    @Test
    fun refusesAnythingThatIsNotSixHexBytes() {
        assertNull(BeaconAddress.normalize(null))
        assertNull(BeaconAddress.normalize(""))
        assertNull(BeaconAddress.normalize("C8:47:8C:00:12"))
        assertNull(BeaconAddress.normalize("C8:47:8C:00:12:AB:CD"))
        assertNull(BeaconAddress.normalize("G8:47:8C:00:12:AB"))
        assertNull(BeaconAddress.normalize("../../tags/x"))
    }
}
