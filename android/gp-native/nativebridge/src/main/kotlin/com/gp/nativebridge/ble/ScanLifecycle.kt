package com.gp.nativebridge.ble

/**
 * When the radio scan should run: while the app wants beacons and Bluetooth is on.
 *
 * Bluetooth can be switched off and on from the quick settings while the app stays on screen.
 * Android drops the scan when it goes off and never tells the app or brings the scan back, so the
 * scanner checks Bluetooth every second and starts the scan again by hand. Pure, with no Android
 * types, so the on/off sequences are unit-tested on the JVM; [BleBeaconScanner] does what it says.
 * Only used on Android's main thread.
 */
class ScanLifecycle {
    /** True between the app's start and stop. */
    var wanted = false
        private set

    /** True while Android is actually scanning for us. */
    var running = false
        private set

    /** The app asked for beacons. Returns true if the radio scan should be started now. */
    fun onStart(bluetoothOn: Boolean): Boolean {
        wanted = true
        return bluetoothOn && !running
    }

    fun onScanStarted() {
        running = true
    }

    /** The app no longer wants beacons. Returns true if a running radio scan should be stopped. */
    fun onStop(): Boolean {
        wanted = false
        val wasRunning = running
        running = false
        return wasRunning
    }

    /** Bluetooth is off, so Android dropped the scan. Returns true the first time (report the beacons lost). */
    fun onBluetoothOff(): Boolean {
        val wasRunning = running
        running = false
        return wasRunning
    }

    /** Bluetooth is on. Returns true if the scan should be started (again). */
    fun onBluetoothOn(): Boolean = wanted && !running

    /**
     * Android refused to scan. The app decides whether to ask again; the Bluetooth check must not
     * retry every second, or Android's limit of 5 starts in 30 seconds blocks the scan for longer.
     */
    fun onScanFailed() {
        running = false
        wanted = false
    }
}
