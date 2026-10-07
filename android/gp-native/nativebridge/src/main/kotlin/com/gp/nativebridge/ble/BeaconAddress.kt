package com.gp.nativebridge.ble

/**
 * The one beacon id format the whole system uses: the beacon's Bluetooth address in
 * uppercase with colons, for example `C8:47:8C:00:12:AB`.
 *
 * We identify beacons by address rather than by an iBeacon or Eddystone id because the
 * beacons stay on their factory firmware (they are never reprogrammed), and the address is
 * the one thing every advertisement carries whatever its format.
 */
object BeaconAddress {
    /** Accepts `aa:bb:..`, `AA-BB-..` or `AABBCCDDEEFF`; returns null for anything else. */
    fun normalize(raw: String?): String? {
        val hex = raw?.trim()?.uppercase()?.replace("-", "")?.replace(":", "") ?: return null
        if (hex.length != 12 || hex.any { it !in '0'..'9' && it !in 'A'..'F' }) return null
        return hex.chunked(2).joinToString(":")
    }
}
