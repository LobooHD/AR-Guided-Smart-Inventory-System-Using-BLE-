package com.gp.nativebridge.ble

import com.gp.nativebridge.util.Hex

/**
 * Which beacon this is, from its iBeacon broadcast: the project UUID (the same on every beacon),
 * a major number (the group, for example one storage room) and a minor number (the tool).
 *
 * We don't use the Bluetooth address: NanoBeacon Config gives every beacon the same default
 * address, and iPhones hide addresses from apps anyway, so the iBeacon numbers are the one id
 * that is unique per beacon and readable on both platforms.
 *
 * Written as text in one format everywhere (database, Unity, logs):
 * `9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1`, UUID uppercase with dashes, numbers in decimal.
 */
data class IBeaconId(val uuid: String, val major: Int, val minor: Int) {
    init {
        require(UUID_SHAPE.matches(uuid)) { "uuid must be uppercase with dashes" }
        require(major in 0..0xFFFF && minor in 0..0xFFFF) { "major and minor are 16-bit" }
    }

    override fun toString(): String = "$uuid:$major:$minor"

    /**
     * The Apple manufacturer data that broadcasts this id (the bytes after the company id), the
     * mirror of [fromManufacturerData]. [measuredPower] is the signal strength at one metre that
     * the frame claims; the phone can't calibrate, so [BeaconAdvertiser] sends the usual -59.
     */
    fun toManufacturerData(measuredPower: Byte): ByteArray {
        val data = ByteArray(IBEACON_LENGTH)
        data[0] = TYPE
        data[1] = LENGTH
        hexToBytes(uuid.replace("-", "")).copyInto(data, 2)
        data[18] = (major ushr 8).toByte()
        data[19] = major.toByte()
        data[20] = (minor ushr 8).toByte()
        data[21] = minor.toByte()
        data[22] = measuredPower
        return data
    }

    companion object {
        /** Bluetooth SIG company id for Apple; iBeacon data travels under it. */
        const val APPLE_COMPANY_ID = 0x004C

        private const val TYPE: Byte = 0x02
        private const val LENGTH: Byte = 0x15
        // Type, length, 16-byte UUID, 2-byte major, 2-byte minor, 1-byte measured power.
        private const val IBEACON_LENGTH = 23
        private val UUID_SHAPE = Regex("^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$")

        /**
         * The manufacturer data a scan filter should match to find every beacon with [uuid]
         * (as in [IBeaconId.uuid]), and its mask: the iBeacon prefix and UUID are compared, major,
         * minor and measured power are left free.
         */
        fun uuidFilter(uuid: String): Pair<ByteArray, ByteArray> {
            require(UUID_SHAPE.matches(uuid)) { "uuid must be uppercase with dashes" }
            val data = ByteArray(IBEACON_LENGTH)
            data[0] = TYPE
            data[1] = LENGTH
            hexToBytes(uuid.replace("-", "")).copyInto(data, 2)
            val mask = ByteArray(IBEACON_LENGTH) { if (it < 18) 0xFF.toByte() else 0 }
            return data to mask
        }

        /**
         * Reads `UUID:major:minor`. The UUID may be lowercase or without dashes (NanoBeacon
         * Config won't accept dashes). Returns null for anything else.
         */
        fun parse(text: String?): IBeaconId? {
            val parts = text?.trim()?.split(":") ?: return null
            if (parts.size != 3) return null
            val hex = parts[0].replace("-", "").uppercase()
            if (hex.length != 32 || hex.any { it !in '0'..'9' && it !in 'A'..'F' }) return null
            val major = parts[1].toIntOrNull()?.takeIf { it in 0..0xFFFF } ?: return null
            val minor = parts[2].toIntOrNull()?.takeIf { it in 0..0xFFFF } ?: return null
            return IBeaconId(withDashes(hex), major, minor)
        }

        /**
         * Reads Apple manufacturer data (the bytes after the company id, as Android's
         * ScanRecord hands them over). Returns null if it isn't an iBeacon.
         */
        fun fromManufacturerData(data: ByteArray?): IBeaconId? {
            if (data == null || data.size < IBEACON_LENGTH || data[0] != TYPE || data[1] != LENGTH) return null
            val hex = Hex.encode(data.copyOfRange(2, 18))
            val major = ((data[18].toInt() and 0xFF) shl 8) or (data[19].toInt() and 0xFF)
            val minor = ((data[20].toInt() and 0xFF) shl 8) or (data[21].toInt() and 0xFF)
            return IBeaconId(withDashes(hex), major, minor)
        }

        private fun withDashes(hex: String): String =
            "${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-" +
                "${hex.substring(16, 20)}-${hex.substring(20)}"

        private fun hexToBytes(hex: String): ByteArray =
            ByteArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    }
}
