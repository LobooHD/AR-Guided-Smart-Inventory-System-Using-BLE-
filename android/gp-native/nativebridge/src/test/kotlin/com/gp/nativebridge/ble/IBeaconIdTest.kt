package com.gp.nativebridge.ble

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class IBeaconIdTest {
    private val uuid = "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C"

    // What beacon #1 broadcasts: Apple manufacturer data after the company id.
    private val beaconOneData = byteArrayOf(0x02, 0x15) +
        hex("9DD3C4678A714F619CCEB5F011ACA86C") +
        byteArrayOf(0x00, 0x01, 0x00, 0x01, 0xC5.toByte())

    @Test
    fun parsesTheDatabaseFormat() {
        assertEquals(IBeaconId(uuid, 1, 1), IBeaconId.parse("$uuid:1:1"))
    }

    @Test
    fun acceptsTheUuidAsNanoBeaconConfigWantsIt() {
        assertEquals(IBeaconId(uuid, 1, 5), IBeaconId.parse("9dd3c4678a714f619cceb5f011aca86c:1:5"))
    }

    @Test
    fun writesOneFormat() {
        assertEquals("$uuid:1:65535", IBeaconId(uuid, 1, 65535).toString())
    }

    @Test
    fun refusesBadText() {
        assertNull(IBeaconId.parse(null))
        assertNull(IBeaconId.parse(""))
        assertNull(IBeaconId.parse(uuid))
        assertNull(IBeaconId.parse("$uuid:1"))
        assertNull(IBeaconId.parse("$uuid:1:65536"))
        assertNull(IBeaconId.parse("$uuid:-1:1"))
        assertNull(IBeaconId.parse("$uuid:1:x"))
        assertNull(IBeaconId.parse("9DD3C467:1:1"))
        assertNull(IBeaconId.parse("ZZD3C4678A714F619CCEB5F011ACA86C:1:1"))
        assertNull(IBeaconId.parse("../../equipment/x:1:1"))
    }

    @Test
    fun readsABeaconBroadcast() {
        assertEquals(IBeaconId(uuid, 1, 1), IBeaconId.fromManufacturerData(beaconOneData))
    }

    @Test
    fun readsBigMajorAndMinorAsUnsigned() {
        val data = beaconOneData.copyOf()
        data[18] = 0xFF.toByte(); data[19] = 0xFE.toByte()
        data[20] = 0x80.toByte(); data[21] = 0x00
        assertEquals(IBeaconId(uuid, 0xFFFE, 0x8000), IBeaconId.fromManufacturerData(data))
    }

    @Test
    fun ignoresBroadcastsThatAreNotIBeacons() {
        assertNull(IBeaconId.fromManufacturerData(null))
        assertNull(IBeaconId.fromManufacturerData(ByteArray(0)))
        assertNull(IBeaconId.fromManufacturerData(beaconOneData.copyOf(22)))
        val other = beaconOneData.copyOf(); other[0] = 0x10
        assertNull(IBeaconId.fromManufacturerData(other))
    }

    @Test
    fun uuidFilterMatchesTheUuidAndLeavesTheNumbersFree() {
        val (data, mask) = IBeaconId.uuidFilter(uuid)
        assertArrayEquals(beaconOneData.copyOf(18), data.copyOf(18))
        assertEquals(18, mask.count { it == 0xFF.toByte() })
        assertTrue(mask.copyOfRange(18, 23).all { it == 0.toByte() })
    }

    @Test(expected = IllegalArgumentException::class)
    fun uuidFilterRefusesAnUnnormalizedUuid() {
        IBeaconId.uuidFilter("9dd3c467-8a71-4f61-9cce-b5f011aca86c")
    }

    private fun hex(s: String) = ByteArray(s.length / 2) { s.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
}
