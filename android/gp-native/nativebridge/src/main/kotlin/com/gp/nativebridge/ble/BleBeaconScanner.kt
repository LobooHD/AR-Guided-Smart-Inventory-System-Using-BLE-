package com.gp.nativebridge.ble

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothManager
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log

/**
 * Listens for the beacons stuck on the tools and reports how near each one is.
 *
 * Read-only: the phone only listens to advertisements. It never connects to a beacon and never
 * writes to one, so the beacons keep their factory settings.
 *
 * Beacons are recognised by their iBeacon UUID, major and minor ([IBeaconId]), not by
 * Bluetooth address. We scan for every beacon with the project UUID, so the app can list the
 * tools nearby and notice when the phone is held against one. Android stops unfiltered scans
 * while the screen is off and throttles apps that start scanning more than 5 times in 30
 * seconds, so the scan always has the UUID filter, and Unity starts it when the app opens or
 * comes back to the front, not repeatedly.
 */
class BleBeaconScanner(
    private val activity: Activity,
    private val listener: BeaconListener,
) {
    private val tracker = BeaconTracker()
    private val handler = Handler(Looper.getMainLooper())
    private val adapter = (activity.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

    // Only read and written on Android's main thread.
    private var scanning = false

    private val callback = object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult) = report(result)

        override fun onBatchScanResults(results: MutableList<ScanResult>) = results.forEach(::report)

        override fun onScanFailed(errorCode: Int) {
            // A second start while one is running: the first scan carries on, so nothing to report.
            if (errorCode == ScanCallback.SCAN_FAILED_ALREADY_STARTED) return
            Log.w(TAG, "Beacon scan failed: $errorCode")
            scanning = false
            handler.removeCallbacks(lostCheck)
            listener.onScanFailed(errorCode)
        }
    }

    private val lostCheck = object : Runnable {
        override fun run() {
            tracker.takeLost(SystemClock.elapsedRealtime()).forEach { listener.onBeaconLost(it.toString()) }
            if (scanning) handler.postDelayed(this, LOST_CHECK_MS)
        }
    }

    fun isSupported(): Boolean =
        adapter != null && activity.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)

    fun isEnabled(): Boolean = adapter?.isEnabled == true

    /**
     * The runtime permissions Unity must ask for before [start] on this Android version.
     * Location is asked for on every version: we use the signal to tell how near a tool is,
     * which is location by Android's definition, and declaring "never for location" would make
     * Android hide some beacon advertisements from us.
     */
    fun requiredPermissions(): Array<String> =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.ACCESS_FINE_LOCATION)
        } else {
            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
        }

    fun hasPermissions(): Boolean = requiredPermissions().all {
        activity.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED
    }

    /**
     * Starts reporting every beacon with [projectUuid] (any spelling). Does nothing if the UUID
     * is invalid, permission is missing, or a scan is already running.
     */
    // hasPermissions() is checked first; lint can't follow the check through the helper.
    @SuppressLint("MissingPermission")
    fun start(projectUuid: String) {
        if (!tracker.listenFor(projectUuid) || !hasPermissions()) return
        val uuid = tracker.projectUuid() ?: return

        val (data, mask) = IBeaconId.uuidFilter(uuid)
        val filters = listOf(ScanFilter.Builder().setManufacturerData(IBeaconId.APPLE_COMPANY_ID, data, mask).build())
        val settings = ScanSettings.Builder()
            // Holding the phone to a tool should open its page at once, so quick updates matter
            // more than battery. The scan stops whenever the app leaves the screen.
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build()
        // start() and stop() both do their work on Android's main thread, in the order they were
        // called, and only check "already scanning" there. Checking it on Unity's thread let a
        // quick stop-then-start (a permission prompt pauses and resumes the app) lose the scan.
        activity.runOnUiThread {
            if (scanning) return@runOnUiThread
            val scanner = adapter?.bluetoothLeScanner ?: return@runOnUiThread
            try {
                scanner.startScan(filters, settings, callback)
                scanning = true
                handler.postDelayed(lostCheck, LOST_CHECK_MS)
            } catch (e: SecurityException) {
                // The user can take the permission away while the app is open.
                Log.w(TAG, "Beacon scan not started: ${e.message}")
            }
        }
    }

    @SuppressLint("MissingPermission")
    fun stop() {
        activity.runOnUiThread {
            handler.removeCallbacks(lostCheck)
            if (!scanning) return@runOnUiThread
            scanning = false
            try {
                adapter?.bluetoothLeScanner?.stopScan(callback)
            } catch (e: SecurityException) {
                Log.w(TAG, "Beacon scan not stopped: ${e.message}")
            } catch (e: IllegalStateException) {
                // Bluetooth was switched off mid-scan; the scan is gone anyway.
                Log.w(TAG, "Beacon scan not stopped: ${e.message}")
            }
        }
    }

    private fun report(result: ScanResult) {
        val data = result.scanRecord?.getManufacturerSpecificData(IBeaconId.APPLE_COMPANY_ID)
        val beacon = IBeaconId.fromManufacturerData(data) ?: return
        val reading = tracker.onSighting(beacon, result.rssi, SystemClock.elapsedRealtime()) ?: return
        listener.onBeaconUpdate(reading.beacon.toString(), reading.smoothedRssi, reading.proximity.name)
    }

    private companion object {
        const val TAG = "GP.Beacon"
        const val LOST_CHECK_MS = 1_000L
    }
}
