package com.gp.nativebridge.util

import org.junit.Assert.assertEquals
import org.junit.Test

class HexTest {
    @Test
    fun encodesUppercaseWithoutSeparators() {
        val uid = byteArrayOf(0x04, 0xA1.toByte(), 0xB2.toByte(), 0x0F, 0x00, 0xFF.toByte(), 0x80.toByte())
        assertEquals("04A1B20F00FF80", Hex.encode(uid))
    }

    @Test
    fun encodesEmptyAsEmpty() {
        assertEquals("", Hex.encode(ByteArray(0)))
    }
}
