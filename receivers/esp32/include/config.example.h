// Copy to config.h (ignored by git) and fill in. One file per receiver: the id and key must match
// an entry in the service's rooms.json.
#pragma once

#define WIFI_SSID "your-wifi"
#define WIFI_PASSWORD "your-wifi-password"

// Where the locating service runs (the laptop's address on the same Wi-Fi), see receivers/README.md.
#define SERVICE_URL "http://192.168.1.10:8787/report"

#define RECEIVER_ID "r1"
#define RECEIVER_KEY "change-me-r1-0000000000"

// Every GP beacon broadcasts this iBeacon UUID (docs/setup/ble-beacons.md); others are ignored.
#define PROJECT_UUID "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C"
