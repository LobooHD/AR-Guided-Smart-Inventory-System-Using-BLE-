# Unity finds these classes and methods by name through JNI, so R8 in the Unity build
# must not rename or strip them.
-keep class com.gp.nativebridge.nfc.** { public *; }
-keep class com.gp.nativebridge.ble.** { public *; }
