package com.gp.nativebridge.ble

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class BeaconAdvertiserTest {
    private val uuid = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C"

    @Test
    fun thePhoneBroadcastsTheFrameTheToolsDo() {
        // Phone #772 (0x0304) after the Apple company id: type, length, UUID, major 2, minor, -59 dBm.
        val expected = byteArrayOf(0x02, 0x15) +
            hex("9DD3C4678A714F619CCEB5F011ACA86C") +
            byteArrayOf(0x00, 0x02, 0x03, 0x04, 0xC5.toByte())
        assertArrayEquals(expected, IBeaconId(uuid, 2, 772).toManufacturerData(BeaconAdvertiser.MEASURED_POWER))
    }

    @Test
    fun theReceiversReadBackWhatThePhoneSends() {
        val phone = IBeaconId(uuid, 2, 65535)
        assertEquals(phone, IBeaconId.fromManufacturerData(phone.toManufacturerData(BeaconAdvertiser.MEASURED_POWER)))
    }

    private fun hex(text: String) = ByteArray(text.length / 2) { text.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
}
