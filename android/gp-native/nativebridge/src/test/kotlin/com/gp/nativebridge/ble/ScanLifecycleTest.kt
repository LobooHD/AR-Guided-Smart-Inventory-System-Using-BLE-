package com.gp.nativebridge.ble

import android.Manifest
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScanLifecycleTest {
    @Test
    fun startsAtOnceWhenBluetoothIsOn() {
        val s = ScanLifecycle()
        assertTrue(s.onStart(bluetoothOn = true))
        s.onScanStarted()
        assertFalse("a second start while running does nothing", s.onStart(bluetoothOn = true))
    }

    @Test
    fun bluetoothSwitchedOffAndOnAgainRestartsTheScan() {
        // Android drops the scan when Bluetooth goes off and doesn't bring it back. Before, the app
        // heard nothing more until it went to the background and back.
        val s = ScanLifecycle()
        s.onStart(bluetoothOn = true)
        s.onScanStarted()

        assertTrue("report the beacons lost", s.onBluetoothOff())
        assertFalse("only once", s.onBluetoothOff())
        assertTrue("start again", s.onBluetoothOn())
        s.onScanStarted()
        assertFalse(s.onBluetoothOn())
    }

    @Test
    fun startedWhileBluetoothIsOffWaitsForIt() {
        val s = ScanLifecycle()
        assertFalse(s.onStart(bluetoothOn = false))
        assertTrue(s.onBluetoothOn())
    }

    @Test
    fun aStoppedScanStaysStoppedWhenBluetoothComesBack() {
        val s = ScanLifecycle()
        s.onStart(bluetoothOn = true)
        s.onScanStarted()
        assertTrue("stop the running scan", s.onStop())
        assertFalse(s.onStop())
        s.onBluetoothOff()
        assertFalse(s.onBluetoothOn())
    }

    @Test
    fun aFailedScanCanBeStartedAgain() {
        val s = ScanLifecycle()
        s.onStart(bluetoothOn = true)
        s.onScanStarted()
        s.onScanFailed()
        assertFalse("not retried by the Bluetooth check", s.onBluetoothOn())
        assertTrue("but the app can ask again", s.onStart(bluetoothOn = true))
    }

    @Test
    fun asksForApproximateLocationTogetherWithPrecise() {
        // Android 12 and newer ignore a request for precise location on its own, so the location
        // prompt never appeared and beacons could only be switched on from the phone's Settings.
        val android12 = BleBeaconScanner.permissionsFor(31).toList()
        assertTrue(android12.containsAll(listOf(
            Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)))

        val android11 = BleBeaconScanner.permissionsFor(30).toList()
        assertTrue(android11.containsAll(listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)))
        assertFalse("BLUETOOTH_SCAN doesn't exist before Android 12", android11.contains(Manifest.permission.BLUETOOTH_SCAN))
    }

    @Test
    fun asksToBroadcastInTheSameBluetoothPrompt() {
        // The phone's own beacon needs BLUETOOTH_ADVERTISE on Android 12+; before that BLUETOOTH_ADMIN covers it.
        assertTrue(BleBeaconScanner.permissionsFor(31).contains(Manifest.permission.BLUETOOTH_ADVERTISE))
        assertFalse(BleBeaconScanner.permissionsFor(30).contains(Manifest.permission.BLUETOOTH_ADVERTISE))
    }
}
