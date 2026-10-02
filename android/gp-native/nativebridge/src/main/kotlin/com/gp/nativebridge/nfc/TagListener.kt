package com.gp.nativebridge.nfc

/** Implemented on the Unity side with AndroidJavaProxy. Keep the name and signature in sync with AndroidNfcTagReader.cs. */
interface TagListener {
    fun onTagScanned(uidHex: String)
}
