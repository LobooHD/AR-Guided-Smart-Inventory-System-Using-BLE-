package com.gp.nativebridge.ble

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log

/**
 * Makes the phone broadcast as an iBeacon, so the room's fixed receivers (`receivers/`) place the
 * person on the room map the way they place a tool.
 *
 * The frame is the one the tools send, with the same project UUID: major 2 says "a phone", and
 * the minor is a number each installation picks once (Unity keeps it). Non-connectable, so nobody
 * can reach the phone through it. Runs exactly while the scan runs: [BleBeaconScanner] starts
 * and stops it with the scan, ticks [followBluetooth] from its one-second check so the
 * advertisement comes back after Bluetooth is switched off and on, and only touches it on
 * Android's main thread. A phone that can't advertise just doesn't; scanning carries on.
 */
class BeaconAdvertiser(
    private val activity: Activity,
    private val adapter: BluetoothAdapter?,
) {
    // The scan's on/off rules fit the advertisement as they are: wanted between start and stop,
    // running while Android actually broadcasts, dropped without a word when Bluetooth goes off.
    private val lifecycle = ScanLifecycle()
    private var data: AdvertiseData? = null
    private val settings = AdvertiseSettings.Builder()
        .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
        .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
        .setConnectable(false)
        // Until stop(); the default would also be 0, but say so.
        .setTimeout(0)
        .build()

    private val callback = object : AdvertiseCallback() {
        override fun onStartSuccess(settingsInEffect: AdvertiseSettings?) {
            Log.i(TAG, "Phone beacon on")
        }

        override fun onStartFailure(errorCode: Int) {
            // A second start while one is running: the first broadcast carries on.
            if (errorCode == ADVERTISE_FAILED_ALREADY_STARTED) return
            // Nothing to tell Unity: the map is drawn from the receivers' side, and the scan is unaffected.
            Log.w(TAG, "Phone beacon not started: $errorCode")
            lifecycle.onScanFailed()
        }
    }

    /** True between [start] and [stop]. */
    val wanted: Boolean get() = lifecycle.wanted

    /**
     * Whether this phone can broadcast at all. Some chipsets can't, and Android answers false
     * while Bluetooth is off, so ask again once it is on.
     */
    fun canAdvertise(): Boolean = adapter?.isMultipleAdvertisementSupported == true

    /** Only on Android 12 and newer; older versions cover it with BLUETOOTH_ADMIN from the manifest. */
    fun hasPermission(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
            activity.checkSelfPermission(Manifest.permission.BLUETOOTH_ADVERTISE) == PackageManager.PERMISSION_GRANTED

    /**
     * Starts broadcasting [id]. Does nothing without permission or if a broadcast is already
     * running. With Bluetooth off it waits and starts once Bluetooth is switched on.
     * Main thread only.
     */
    fun start(id: IBeaconId) {
        if (!hasPermission()) return
        data = AdvertiseData.Builder()
            .addManufacturerData(IBeaconId.APPLE_COMPANY_ID, id.toManufacturerData(MEASURED_POWER))
            // The frame is 27 of the 31 bytes; the name would not fit, and nobody reads it.
            .setIncludeDeviceName(false)
            .setIncludeTxPowerLevel(false)
            .build()
        if (lifecycle.onStart(adapter?.isEnabled == true)) startRadio()
    }

    /** Main thread only. */
    @SuppressLint("MissingPermission")
    fun stop() {
        if (!lifecycle.onStop()) return
        try {
            adapter?.bluetoothLeAdvertiser?.stopAdvertising(callback)
        } catch (e: SecurityException) {
            Log.w(TAG, "Phone beacon not stopped: ${e.message}")
        } catch (e: IllegalStateException) {
            // Bluetooth was switched off meanwhile; the broadcast is gone anyway.
            Log.w(TAG, "Phone beacon not stopped: ${e.message}")
        }
    }

    /** Called once a second by the scanner's Bluetooth check. Main thread only. */
    fun followBluetooth(bluetoothOn: Boolean) {
        if (bluetoothOn) {
            if (lifecycle.onBluetoothOn() && hasPermission()) startRadio()
        } else {
            lifecycle.onBluetoothOff()
        }
    }

    // hasPermission() is checked by the callers; lint can't follow the check through the helper.
    @SuppressLint("MissingPermission")
    private fun startRadio() {
        if (!canAdvertise()) {
            Log.i(TAG, "This phone can't broadcast as a beacon; the receivers won't place it")
            return
        }
        // Null while Bluetooth is off or still turning on; the next check tries again.
        val advertiser = adapter?.bluetoothLeAdvertiser ?: return
        val frame = data ?: return
        try {
            advertiser.startAdvertising(settings, frame, callback)
            lifecycle.onScanStarted()
        } catch (e: SecurityException) {
            // The user can take the permission away while the app is open.
            Log.w(TAG, "Phone beacon not started: ${e.message}")
        } catch (e: IllegalStateException) {
            // Bluetooth went off between the check and the start.
            Log.w(TAG, "Phone beacon not started: ${e.message}")
        }
    }

    companion object {
        private const val TAG = "GP.Beacon"

        /** The usual iBeacon "signal at one metre", -59 dBm; the tools' beacons claim the same. */
        const val MEASURED_POWER: Byte = 0xC5.toByte()
    }
}
