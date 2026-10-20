package com.gp.nativebridge.ble

/**
 * Implemented on the Unity side with AndroidJavaProxy. Keep names and signatures in sync with
 * the C# wrapper. Calls arrive on Android's main thread, not Unity's, so the C# side must hand
 * them to the main-thread dispatcher before touching any Unity object.
 *
 * [beaconId] is always `UUID:major:minor`, see [IBeaconId].
 */
interface BeaconListener {
    /** [proximity] is one of `FAR`, `NEAR`, `CLOSE`, `IMMEDIATE`. */
    fun onBeaconUpdate(beaconId: String, smoothedRssi: Int, proximity: String)

    /** The beacon hasn't been heard for a few seconds (out of range, or its battery is flat). */
    fun onBeaconLost(beaconId: String)

    /** Android refused to scan. [errorCode] is a ScanCallback.SCAN_FAILED_* value. */
    fun onScanFailed(errorCode: Int)
}
