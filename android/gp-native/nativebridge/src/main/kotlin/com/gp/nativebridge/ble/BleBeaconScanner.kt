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
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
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
 * comes back to the front, not repeatedly. The one restart we do ourselves is when Bluetooth
 * comes back on ([ScanLifecycle]).
 *
 * The phone also broadcasts as a beacon itself while it scans ([BeaconAdvertiser]), so the room's
 * fixed receivers place the person on the room map like a tool.
 */
class BleBeaconScanner(
    private val activity: Activity,
    private val listener: BeaconListener,
) {
    private val tracker = BeaconTracker()
    private val handler = Handler(Looper.getMainLooper())
    private val adapter = (activity.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
    private val advertiser = BeaconAdvertiser(activity, adapter)

    // Only read and written on Android's main thread.
    private val lifecycle = ScanLifecycle()
    private var filters: List<ScanFilter> = emptyList()
    private val settings = ScanSettings.Builder()
        // Holding the phone to a tool should open its page at once, so quick updates matter
        // more than battery. The scan stops whenever the app leaves the screen.
        .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
        .build()

    private val callback = object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult) = report(result)

        override fun onBatchScanResults(results: MutableList<ScanResult>) = results.forEach(::report)

        override fun onScanFailed(errorCode: Int) {
            // A second start while one is running: the first scan carries on, so nothing to report.
            if (errorCode == ScanCallback.SCAN_FAILED_ALREADY_STARTED) return
            Log.w(TAG, "Beacon scan failed: $errorCode")
            lifecycle.onScanFailed()
            listener.onScanFailed(errorCode)
        }
    }

    // Once a second while the app wants beacons (or to be one): report the ones gone quiet, and
    // follow Bluetooth being switched off and on (Android drops the scan and the advertisement
    // without a word and never restarts them).
    private val lostCheck = object : Runnable {
        override fun run() {
            tracker.takeLost(SystemClock.elapsedRealtime()).forEach { listener.onBeaconLost(it.toString()) }
            followBluetooth()
            if (lifecycle.wanted || advertiser.wanted) handler.postDelayed(this, LOST_CHECK_MS)
        }
    }

    fun isSupported(): Boolean =
        adapter != null && activity.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)

    fun isEnabled(): Boolean = adapter?.isEnabled == true

    /**
     * Whether the phone's Location setting is on. We don't declare "never for location", so Android
     * hands over no scan results at all while it is off, even with Bluetooth on and allowed.
     */
    fun isLocationEnabled(): Boolean {
        val manager = activity.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return manager.isLocationEnabled
        @Suppress("DEPRECATION")
        val mode = Settings.Secure.getInt(activity.contentResolver, Settings.Secure.LOCATION_MODE, Settings.Secure.LOCATION_MODE_OFF)
        @Suppress("DEPRECATION")
        return mode != Settings.Secure.LOCATION_MODE_OFF
    }

    /**
     * The runtime permissions Unity must ask for before [start] on this Android version.
     * Location is asked for on every version: we use the signal to tell how near a tool is,
     * which is location by Android's definition, and declaring "never for location" would make
     * Android hide some beacon advertisements from us.
     */
    fun requiredPermissions(): Array<String> = permissionsFor(Build.VERSION.SDK_INT)

    fun hasPermissions(): Boolean = requiredPermissions().all {
        activity.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED
    }

    /**
     * Starts reporting every beacon with [projectUuid] (any spelling). Does nothing if the UUID
     * is invalid, permission is missing, or a scan is already running. With Bluetooth off it
     * waits and starts once Bluetooth is switched on.
     */
    fun start(projectUuid: String) {
        if (!tracker.listenFor(projectUuid) || !hasPermissions()) return
        val uuid = tracker.projectUuid() ?: return

        val (data, mask) = IBeaconId.uuidFilter(uuid)
        val wanted = listOf(ScanFilter.Builder().setManufacturerData(IBeaconId.APPLE_COMPANY_ID, data, mask).build())
        // start() and stop() both do their work on Android's main thread, in the order they were
        // called, and only check "already scanning" there. Checking it on Unity's thread let a
        // quick stop-then-start (a permission prompt pauses and resumes the app) lose the scan.
        activity.runOnUiThread {
            filters = wanted
            val firstStart = !lifecycle.wanted
            if (lifecycle.onStart(isEnabled())) startRadioScan()
            if (firstStart) scheduleLostCheck()
        }
    }

    /**
     * Whether this phone can broadcast as a beacon. False on chipsets that can't, and while
     * Bluetooth is off (Android can't tell until it is on).
     */
    fun canAdvertise(): Boolean = advertiser.canAdvertise()

    /**
     * Makes the phone broadcast as an iBeacon with [projectUuid], [major] and [minor], so the
     * fixed receivers place it on the room map. Does nothing if the id is invalid or permission
     * is missing; with Bluetooth off it waits and starts once Bluetooth is on. A phone that can't
     * advertise logs a line and carries on scanning.
     */
    fun startAdvertising(projectUuid: String, major: Int, minor: Int) {
        val id = IBeaconId.parse("$projectUuid:$major:$minor") ?: return
        activity.runOnUiThread {
            val firstStart = !lifecycle.wanted && !advertiser.wanted
            advertiser.start(id)
            if (firstStart) scheduleLostCheck()
        }
    }

    fun stopAdvertising() {
        activity.runOnUiThread { advertiser.stop() }
    }

    private fun scheduleLostCheck() {
        handler.removeCallbacks(lostCheck)
        handler.postDelayed(lostCheck, LOST_CHECK_MS)
    }

    @SuppressLint("MissingPermission")
    fun stop() {
        activity.runOnUiThread {
            if (!advertiser.wanted) handler.removeCallbacks(lostCheck)
            if (!lifecycle.onStop()) return@runOnUiThread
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

    // hasPermissions() is checked in start(); lint can't follow the check through the helper.
    @SuppressLint("MissingPermission")
    private fun startRadioScan() {
        // Null while Bluetooth is off or still turning on; the next check tries again.
        val scanner = adapter?.bluetoothLeScanner ?: return
        try {
            scanner.startScan(filters, settings, callback)
            lifecycle.onScanStarted()
        } catch (e: SecurityException) {
            // The user can take the permission away while the app is open.
            Log.w(TAG, "Beacon scan not started: ${e.message}")
        } catch (e: IllegalStateException) {
            // Bluetooth went off between the check and the start.
            Log.w(TAG, "Beacon scan not started: ${e.message}")
        }
    }

    private fun followBluetooth() {
        val on = isEnabled()
        advertiser.followBluetooth(on)
        if (on) {
            if (lifecycle.onBluetoothOn() && hasPermissions()) startRadioScan()
        } else if (lifecycle.onBluetoothOff()) {
            // Nothing will be heard until Bluetooth is back, so say so now rather than in 5 seconds.
            tracker.takeAll().forEach { listener.onBeaconLost(it.toString()) }
        }
    }

    private fun report(result: ScanResult) {
        val data = result.scanRecord?.getManufacturerSpecificData(IBeaconId.APPLE_COMPANY_ID)
        val beacon = IBeaconId.fromManufacturerData(data) ?: return
        val reading = tracker.onSighting(beacon, result.rssi, SystemClock.elapsedRealtime()) ?: return
        listener.onBeaconUpdate(reading.beacon.toString(), reading.smoothedRssi, reading.proximity.name)
    }

    companion object {
        private const val TAG = "GP.Beacon"
        private const val LOST_CHECK_MS = 1_000L

        /**
         * The permissions to ask for on Android [sdkInt]. Approximate location is asked for together
         * with precise: Android 12 and newer ignore a request for precise location on its own, so
         * the prompt never showed. Precise is what scanning needs; approximate comes with it.
         * Android 12+ also wants BLUETOOTH_ADVERTISE for the phone's own beacon; it is asked for
         * in the same prompt, so there is one Bluetooth question, not two.
         */
        // The Bluetooth permissions are only handed out for Android 12+ (the sdkInt check); lint can't follow a parameter.
        @SuppressLint("InlinedApi")
        fun permissionsFor(sdkInt: Int): Array<String> =
            if (sdkInt >= Build.VERSION_CODES.S) {
                arrayOf(
                    Manifest.permission.BLUETOOTH_SCAN,
                    Manifest.permission.BLUETOOTH_ADVERTISE,
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION,
                )
            } else {
                arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
            }
    }
}
