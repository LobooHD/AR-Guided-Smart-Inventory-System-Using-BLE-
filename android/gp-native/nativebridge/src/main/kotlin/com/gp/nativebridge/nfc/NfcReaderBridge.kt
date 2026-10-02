package com.gp.nativebridge.nfc

import android.app.Activity
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Bundle
import android.util.Log
import com.gp.nativebridge.util.Hex

/**
 * Reads NFC tag UIDs while the app is in the foreground, using reader mode.
 *
 * Reader mode (rather than intent filters) means the tap goes straight to our app instead
 * of Android popping up "choose an app", and other apps cannot grab our tags while we are open.
 * We only read the UID; nothing is ever written to a tag.
 */
class NfcReaderBridge(
    private val activity: Activity,
    private val listener: TagListener,
) {
    private val adapter: NfcAdapter? = NfcAdapter.getDefaultAdapter(activity)

    private val callback = NfcAdapter.ReaderCallback { tag: Tag ->
        val id = tag.id ?: return@ReaderCallback
        listener.onTagScanned(Hex.encode(id))
    }

    fun isSupported(): Boolean = adapter != null

    fun isEnabled(): Boolean = adapter?.isEnabled == true

    fun start() {
        val nfc = adapter ?: return
        activity.runOnUiThread {
            try {
                nfc.enableReaderMode(activity, callback, READER_FLAGS, Bundle())
            } catch (e: IllegalStateException) {
                // Thrown if the activity is not resumed yet; Unity calls start() again on resume.
                Log.w(TAG, "Reader mode not enabled: ${e.message}")
            }
        }
    }

    fun stop() {
        val nfc = adapter ?: return
        activity.runOnUiThread {
            try {
                nfc.disableReaderMode(activity)
            } catch (e: IllegalStateException) {
                Log.w(TAG, "Reader mode not disabled: ${e.message}")
            }
        }
    }

    private companion object {
        const val TAG = "GP.Nfc"

        // All common tag types, and skip the NDEF check because we only need the UID.
        const val READER_FLAGS = NfcAdapter.FLAG_READER_NFC_A or
            NfcAdapter.FLAG_READER_NFC_B or
            NfcAdapter.FLAG_READER_NFC_F or
            NfcAdapter.FLAG_READER_NFC_V or
            NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK
    }
}
